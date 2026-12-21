-- Reuse sentence favorites and resolve the user's pinned material version.
ALTER VIEW favorite_content RENAME TO legacy_favorite_content;
CREATE VIEW favorite_content AS
 SELECT * FROM legacy_favorite_content
 UNION ALL
 SELECT 'reading_sentence','study-' || item.key,item.value->>'title',
        coalesce(item.value->>'q',''),'', '/study?source=' || item.key, p.user_id
 FROM study_profiles p JOIN study_catalog c USING(revision)
 CROSS JOIN LATERAL jsonb_each(c.payload->'items') item
 WHERE p.state->'First' ? item.key OR item.key LIKE 'dict%'
 UNION ALL
 SELECT 'reading_sentence','study-r'||(b.n-1)||(r.n-1),b.book->>'title',
        r.line->>0,'','/study?source=r'||(b.n-1)||(r.n-1),p.user_id
 FROM study_profiles p JOIN study_catalog c USING(revision)
 CROSS JOIN LATERAL jsonb_array_elements(c.payload->'books') WITH ORDINALITY b(book,n)
 CROSS JOIN LATERAL jsonb_array_elements(b.book->'r') WITH ORDINALITY r(line,n);
