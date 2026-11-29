package main

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

type asset struct {
	Path, Hash, Kind, MIME, Bucket, Key string
	Size                                int64
}

func runImport(ctx context.Context, args []string) error {
	fs := flag.NewFlagSet("import", flag.ContinueOnError)
	out := fs.String("out", "", "material pack directory")
	reviewed := fs.Bool("reviewed", false, "confirm subtitle text, readings and timings were reviewed")
	target := fs.String("target", "", "storage target: local or minio")
	dbEnv := fs.String("database-env", "", "name of environment variable holding the PostgreSQL connection URL")
	dbName := fs.String("expect-database", "", "optional expected current_database()")
	staticDir := fs.String("static-dir", "", "local learner TEMPLATE_DIR")
	audioDir := fs.String("audio-dir", "", "local learner AUDIO_STORE_PATH")
	endpoint := fs.String("minio-endpoint", "", "MinIO URL including http:// or https://")
	audioBucket := fs.String("audio-bucket", "", "destination MinIO audio bucket")
	videoBucket := fs.String("video-bucket", "", "destination MinIO video bucket")
	if err := parseFlags(fs, args); err != nil {
		return err
	}
	if !*reviewed {
		return fmt.Errorf("review captions.json and source.json, then pass --reviewed")
	}
	dsn := os.Getenv(*dbEnv)
	if *dbEnv == "" || strings.TrimSpace(dsn) == "" {
		return fmt.Errorf("--database-env must name a set PostgreSQL URL environment variable")
	}
	switch *target {
	case "local":
		if *staticDir == "" || *audioDir == "" || *endpoint != "" || *audioBucket != "" || *videoBucket != "" {
			return fmt.Errorf("local target uses --static-dir and --audio-dir")
		}
	case "minio":
		if *endpoint == "" || *audioBucket == "" || *videoBucket == "" || *staticDir != "" || *audioDir != "" {
			return fmt.Errorf("minio target uses --minio-endpoint, --audio-bucket and --video-bucket")
		}
	default:
		return fmt.Errorf("--target must be local or minio")
	}

	pack, err := buildPack(ctx, *out)
	if err != nil {
		return err
	}
	if *target == "minio" {
		if err := validateSharedSource(pack.Config["source"].(source)); err != nil {
			return err
		}
	}
	var m manifest
	if err := readJSON(filepath.Join(*out, "manifest.json"), &m); err != nil {
		return err
	}
	video, err := checkAsset(filepath.Join(*out, "media.mp4"), m.VideoHash, "lesson_shadowing", "video/mp4", *videoBucket)
	if err != nil {
		return err
	}
	audio, err := checkAsset(filepath.Join(*out, "audio.wav"), m.AudioHash, "lesson_audio", "audio/wav", *audioBucket)
	if err != nil {
		return err
	}
	video.Key = "lessons/shadowing/" + m.VideoHash[:16] + ".mp4"
	audio.Key = "lessons/shadowing/" + m.AudioHash[:16] + ".wav"

	var destination []string
	var client *minio.Client
	if *target == "minio" {
		client, err = minioClient(*endpoint)
		if err != nil {
			return err
		}
		destination = []string{*target, strings.TrimRight(*endpoint, "/"), *audioBucket, *videoBucket}
	} else {
		staticPath, err := filepath.Abs(*staticDir)
		if err != nil {
			return fmt.Errorf("resolve --static-dir: %w", err)
		}
		audioPath, err := filepath.Abs(*audioDir)
		if err != nil {
			return fmt.Errorf("resolve --audio-dir: %w", err)
		}
		destination = []string{*target, staticPath, audioPath}
	}
	fingerprintJSON, err := json.Marshal([]any{pack, m.AudioHash, m.VideoHash, destination})
	if err != nil {
		return fmt.Errorf("encode material fingerprint: %w", err)
	}
	fingerprint := fmt.Sprintf("%x", sha256.Sum256(fingerprintJSON))
	pack.Config["material_fingerprint"] = fingerprint

	conn, err := pgx.Connect(ctx, dsn)
	if err != nil {
		return fmt.Errorf("connect PostgreSQL using %s: %w", *dbEnv, err)
	}
	defer conn.Close(ctx)
	var database string
	if err := conn.QueryRow(ctx, "SELECT current_database()").Scan(&database); err != nil {
		return fmt.Errorf("identify destination database: %w", err)
	}
	if *dbName != "" && database != *dbName {
		return fmt.Errorf("connected to database %q, expected %q", database, *dbName)
	}
	fmt.Printf("Importing into PostgreSQL %s and %s storage\n", database, *target)

	tx, err := conn.Begin(ctx)
	if err != nil {
		return fmt.Errorf("begin lesson import: %w", err)
	}
	defer tx.Rollback(ctx)
	// Serialize retries of this lesson. The unique constraint also protects imports
	// made through other entry points which don't take this lock.
	if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", pack.Level+"\n"+pack.Title); err != nil {
		return fmt.Errorf("lock lesson identity: %w", err)
	}
	var lessonID int64
	var existingFingerprint string
	err = tx.QueryRow(ctx, `
		SELECT id, COALESCE(shadowing_config_json->>'material_fingerprint', '')
		FROM lessons WHERE title=$1 AND jlpt_level=$2 FOR UPDATE`, pack.Title, pack.Level).Scan(&lessonID, &existingFingerprint)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return fmt.Errorf("check for existing lesson: %w", err)
	}
	if lessonID != 0 && existingFingerprint != fingerprint {
		return fmt.Errorf("lesson %q (%s) already exists with different content or storage; choose a distinct title", pack.Title, pack.Level)
	}

	var videoID, audioID *int64
	if client != nil {
		for _, data := range []asset{video, audio} {
			exists, err := client.BucketExists(ctx, data.Bucket)
			if err != nil {
				return fmt.Errorf("check MinIO bucket %s: %w", data.Bucket, err)
			}
			if !exists {
				return fmt.Errorf("MinIO bucket %s does not exist", data.Bucket)
			}
		}
		v, err := uploadAndRegister(ctx, tx, client, video)
		if err != nil {
			return err
		}
		a, err := uploadAndRegister(ctx, tx, client, audio)
		if err != nil {
			return err
		}
		videoID, audioID = &v, &a
		pack.Config["video_url"] = fmt.Sprintf("/api/v1/videos/%d/stream", v)
		pack.Config["media_url"] = pack.Config["video_url"]
		pack.Config["audio_url"] = fmt.Sprintf("/api/v1/audio/%d/stream", a)
	} else {
		if err := copyAsset(video, filepath.Join(*staticDir, strings.TrimPrefix(pack.VideoURL, "/"))); err != nil {
			return err
		}
		if err := copyAsset(audio, filepath.Join(*audioDir, strings.TrimPrefix(pack.AudioURL, "/audio/"))); err != nil {
			return err
		}
	}
	if lessonID == 0 {
		lessonID, err = insertLesson(ctx, tx, pack, videoID, audioID)
		if err != nil {
			return err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("commit lesson import: %w", err)
	}
	fmt.Printf("Lesson %d, %d subtitles\n  Page: /lesson/%d/shadowing\n  Video: %s\n  Audio: %s\n",
		lessonID, len(pack.Sentences), lessonID, pack.Config["video_url"], pack.Config["audio_url"])
	return nil
}

func validateSharedSource(src source) error {
	switch src.Type {
	case "owned", "licensed", "open_license", "tts_generated", "user_supplied_file":
	default:
		return fmt.Errorf("MinIO publication needs a reviewed source_type in source.json (owned, licensed, open_license, tts_generated or user_supplied_file)")
	}
	if strings.TrimSpace(src.License) == "" || strings.TrimSpace(src.PermissionNote) == "" {
		return fmt.Errorf("MinIO publication needs license and permission_note in source.json")
	}
	if src.Type == "open_license" && strings.TrimSpace(src.URL) == "" {
		return fmt.Errorf("open_license requires source_url in source.json")
	}
	return nil
}

func minioClient(endpoint string) (*minio.Client, error) {
	server, err := url.Parse(endpoint)
	if err != nil || (server.Scheme != "http" && server.Scheme != "https") ||
		server.Host == "" || server.User != nil || server.Fragment != "" || server.RawQuery != "" ||
		(server.Path != "" && server.Path != "/") {
		return nil, fmt.Errorf("--minio-endpoint must be an HTTP(S) origin")
	}
	access, secret := os.Getenv("MINIO_ACCESS_KEY"), os.Getenv("MINIO_SECRET_KEY")
	if access == "" || secret == "" {
		return nil, fmt.Errorf("set MINIO_ACCESS_KEY and MINIO_SECRET_KEY for the selected endpoint")
	}
	client, err := minio.New(server.Host, &minio.Options{
		Creds: credentials.NewStaticV4(access, secret, os.Getenv("MINIO_SESSION_TOKEN")), Secure: server.Scheme == "https",
	})
	if err != nil {
		return nil, fmt.Errorf("configure MinIO client: %w", err)
	}
	return client, nil
}

func checkAsset(path, expected, kind, mime, bucket string) (asset, error) {
	hash, size, err := fileDigest(path)
	if err != nil {
		return asset{}, err
	}
	if hash != expected || size == 0 {
		return asset{}, fmt.Errorf("media file %s does not match its manifest; prepare a fresh pack", path)
	}
	return asset{Path: path, Hash: hash, Size: size, Kind: kind, MIME: mime, Bucket: bucket}, nil
}

func copyAsset(a asset, destination string) error {
	hash, _, err := fileDigest(destination)
	if err == nil {
		if hash != a.Hash {
			return fmt.Errorf("existing destination %s has different contents", destination)
		}
		return nil
	}
	if !errors.Is(err, os.ErrNotExist) {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(destination), 0755); err != nil {
		return fmt.Errorf("create local media directory: %w", err)
	}
	input, err := os.Open(a.Path)
	if err != nil {
		return fmt.Errorf("open media for copying: %w", err)
	}
	defer input.Close()
	staged, err := os.CreateTemp(filepath.Dir(destination), ".shadowing-media-*")
	if err != nil {
		return fmt.Errorf("stage local media %s: %w", destination, err)
	}
	defer os.Remove(staged.Name())
	_, copyErr := io.Copy(staged, input)
	if err := errors.Join(copyErr, staged.Chmod(0644), staged.Close()); err != nil {
		return fmt.Errorf("copy local media %s: %w", destination, err)
	}
	err = os.Link(staged.Name(), destination)
	if errors.Is(err, os.ErrExist) {
		// Another import may have published this content-addressed file while copying.
		hash, _, err := fileDigest(destination)
		if err != nil {
			return err
		}
		if hash != a.Hash {
			return fmt.Errorf("existing destination %s has different contents", destination)
		}
		return nil
	}
	if err != nil {
		return fmt.Errorf("publish local media %s: %w", destination, err)
	}
	return nil
}

func uploadAndRegister(ctx context.Context, tx pgx.Tx, client *minio.Client, a asset) (int64, error) {
	info, err := client.StatObject(ctx, a.Bucket, a.Key, minio.StatObjectOptions{})
	if code := minio.ToErrorResponse(err).Code; code == "NoSuchKey" || code == "NoSuchObject" {
		fmt.Printf("Uploading %s/%s…\n", a.Bucket, a.Key)
		options := minio.PutObjectOptions{
			ContentType: a.MIME, UserMetadata: map[string]string{"sha256": a.Hash}, SendContentMd5: true,
		}
		options.SetMatchETagExcept("*")
		_, err = client.FPutObject(ctx, a.Bucket, a.Key, a.Path, options)
		if err != nil && minio.ToErrorResponse(err).Code != "PreconditionFailed" {
			return 0, fmt.Errorf("upload %s to %s: %w", a.Path, a.Bucket, err)
		}
		info, err = client.StatObject(ctx, a.Bucket, a.Key, minio.StatObjectOptions{})
	}
	if err != nil {
		return 0, fmt.Errorf("verify object %s/%s: %w", a.Bucket, a.Key, err)
	}
	if info.Size != a.Size || info.ContentType != a.MIME {
		return 0, fmt.Errorf("existing object %s/%s has different size or MIME type", a.Bucket, a.Key)
	}
	if digest := info.Metadata.Get("X-Amz-Meta-Sha256"); digest != "" {
		if digest != a.Hash {
			return 0, fmt.Errorf("existing object %s/%s has a different SHA-256", a.Bucket, a.Key)
		}
	} else if err := verifyObjectBytes(ctx, client, a); err != nil {
		return 0, err
	}

	table := "audio_objects"
	if a.Kind == "lesson_shadowing" {
		table = "video_objects"
	}
	// table is chosen above from the two fixed schema table names.
	var id int64
	err = tx.QueryRow(ctx, `
		INSERT INTO `+table+` (bucket, object_key, kind, visibility, content_sha256, size_bytes, mime_type)
		VALUES ($1,$2,$3,'public',$4,$5,$6)
		ON CONFLICT (bucket,object_key) DO NOTHING RETURNING id`,
		a.Bucket, a.Key, a.Kind, a.Hash, a.Size, a.MIME).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		err = tx.QueryRow(ctx, `
			SELECT id FROM `+table+` WHERE bucket=$1 AND object_key=$2 AND kind=$3
			AND visibility='public' AND content_sha256=$4 AND size_bytes=$5 AND mime_type=$6 AND deleted_at IS NULL`,
			a.Bucket, a.Key, a.Kind, a.Hash, a.Size, a.MIME).Scan(&id)
	}
	if err != nil {
		return 0, fmt.Errorf("register %s/%s; check any existing media record: %w", a.Bucket, a.Key, err)
	}
	return id, nil
}

func verifyObjectBytes(ctx context.Context, client *minio.Client, a asset) error {
	reader, err := client.GetObject(ctx, a.Bucket, a.Key, minio.GetObjectOptions{})
	if err != nil {
		return fmt.Errorf("open existing object %s/%s: %w", a.Bucket, a.Key, err)
	}
	defer reader.Close()
	hash := sha256.New()
	n, err := io.Copy(hash, reader)
	if err != nil {
		return fmt.Errorf("hash existing object %s/%s: %w", a.Bucket, a.Key, err)
	}
	if n != a.Size || fmt.Sprintf("%x", hash.Sum(nil)) != a.Hash {
		return fmt.Errorf("existing object %s/%s does not match the input media", a.Bucket, a.Key)
	}
	return nil
}

func insertLesson(ctx context.Context, tx pgx.Tx, pack lessonPack, videoID, audioID *int64) (int64, error) {
	config, err := json.Marshal(pack.Config)
	if err != nil {
		return 0, fmt.Errorf("encode lesson config: %w", err)
	}
	count := 0
	for _, cue := range pack.Sentences {
		for _, token := range cue.Tokens {
			count += len([]rune(token.Surface))
		}
	}
	var id int64
	err = tx.QueryRow(ctx, `
		INSERT INTO lessons (title,jlpt_level,tags,char_count,shadowing_enabled,shadowing_version,
			shadowing_config_json,video_object_id,audio_object_id)
		VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)
		ON CONFLICT (title,jlpt_level) DO NOTHING RETURNING id`,
		pack.Title, pack.Level, pack.Tags, count, pack.Enabled, pack.Version, config, videoID, audioID).Scan(&id)
	if err != nil {
		return 0, fmt.Errorf("insert lesson %q: %w", pack.Title, err)
	}
	for _, cue := range pack.Sentences {
		tokens, err := json.Marshal(cue.Tokens)
		if err != nil {
			return 0, fmt.Errorf("encode cue %d: %w", cue.Index+1, err)
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO lesson_sentences (lesson_id,position,tokens,chinese,start_ms,end_ms,paragraph)
			VALUES ($1,$2,$3::jsonb,$4,$5,$6,$7)`, id, cue.Index, tokens, cue.Chinese, cue.StartMS, cue.EndMS, cue.Paragraph); err != nil {
			return 0, fmt.Errorf("insert cue %d: %w", cue.Index+1, err)
		}
	}
	return id, nil
}
