# NAS 上的 LibreTranslate

在支持 Docker Compose 的 amd64 或 arm64 NAS 上导入同目录的 [compose.yaml](compose.yaml)。配置使用 CPU 镜像，默认启动一个进程。首次启动需要联网下载中、日、英和繁体中文模型。模型存放在命名卷中，中日互译通过英语中转。

## 在 NAS 上启动

在 `compose.yaml` 所在目录运行以下命令，或在 NAS 的容器管理界面导入文件。

```bash
docker compose up -d
docker compose logs -f libretranslate
```

初次下载完成后，`docker compose ps` 应显示服务为 `healthy`。在 NAS 上查看语言及其可用目标语种。

```bash
curl -fsS http://127.0.0.1:15000/languages
```

默认只监听 NAS 的 `127.0.0.1:15000`。同一台机器上的后端可以直接访问。后端在另一台机器时，可以将下列值写入 Compose 目录下的 `.env`，将地址换成 NAS 的局域网或 VPN 地址，并让该端口仅对学习端后端可达。跨公网访问时可通过私有隧道连接默认监听地址。

```dotenv
LIBRETRANSLATE_BIND_IP=192.168.1.20
LIBRETRANSLATE_PORT=15000
```

首次下载中断且语言不全时，恢复网络后可用 `LT_UPDATE_MODELS=true docker compose up -d --force-recreate` 补齐模型。

## 学习端配置

本地在仓库的 `.env.local` 写入后端能访问的基础地址，省略 `/translate` 和 `/detect`。后端另有进程在运行时，先停止该进程，再用 `make start-backend` 启动。

```dotenv
LIBRETRANSLATE_URL=http://192.168.1.20:15000
LIBRETRANSLATE_API_KEY=
```

GitHub Actions 部署时，将 `LIBRETRANSLATE_URL` 设置为 Actions Variable。实例启用了 API 密钥时，将 `LIBRETRANSLATE_API_KEY` 设置为 Actions Secret。部署前可在学习端后端所在的机器上访问该地址下的 `/languages`，确认服务可达。

## 可选 API 密钥

在 NAS 的 Compose `.env` 中设置 `LT_API_KEYS=true` 和 `LT_REQ_LIMIT=0`，然后运行 `docker compose up -d`。以下命令生成一个每分钟限 60 个请求的密钥，将输出的密钥填到学习端的 `LIBRETRANSLATE_API_KEY`。

```bash
docker compose exec libretranslate ltmanage keys --api-keys-db-path /home/libretranslate/.local/api_keys.db add 60
```
