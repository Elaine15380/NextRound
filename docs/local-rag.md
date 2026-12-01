# 本地资料检索

NextRound 使用本地 BGE-small-zh-v1.5 的 INT8 ONNX 版本生成向量，并以用户 ID 隔离存储在现有 PostgreSQL 的 `interview_vectors` 表中。当前使用 USearch 的 HNSW 近似索引选出候选片段，再结合关键词与精确相似度排序。索引按用户和可访问的岗位范围构建，向量继续保存在原有数据库中，无需替换 PostgreSQL 或安装 pgvector。全资料索引保存在 `.local-tools/rag/index/`，按岗位限定的索引在内存中生成。

首次检索会按需切分资料、生成并保存向量，可能需要等待。新增或更新资料后，下次相关检索自动生成新向量并更新相应索引，不需要手动执行命令；全资料检索时会清理不再对应当前资料的旧向量和索引文件。只进行岗位范围检索时，旧缓存可能暂时保留，直到下一次全资料检索。模型与缓存目录 `.local-tools/rag/` 被 Git 忽略，数据库应继续按原有方式备份。

当前机器启用方式（需要同时保留飞书 CLI）：

```bash
docker compose -f docker-compose.yml -f docker-compose.feishu.yml -f docker-compose.rag.yml up -d --no-deps app
```

不需要飞书时可以去掉 `-f docker-compose.feishu.yml`。不加载 `docker-compose.rag.yml` 时，系统使用原有关键词检索。重新部署前先执行数据库迁移。运行模型需要把分词文件 `tokenizer.json` 和 `model_int8.onnx` 放在 `.local-tools/rag/model/`，以及与容器 Python 3.12 兼容的 `numpy==2.2.6`、`onnxruntime==1.22.1`、`tokenizers==0.21.4`、`usearch==2.21.0`、`simsimd==6.5.3` 放在 `.local-tools/rag/python/`。模型来自 `Xenova/bge-small-zh-v1.5`，此安装使用的 `model_int8.onnx` SHA-256 为 `b9837c19ce154ff0726d398ee77abbc03a7faf0476c6f93016c84e531be7ebb5`。

本地向量化不发送资料到外部。使用对话或生成等 AI 功能时，问题及检索到的片段仍会发送给所选对话模型，可能产生费用；转写整理只能基于原文，检索资料不得补写事实。

如果需要主动重建所有资料索引并清理过期缓存，可在后端容器运行 `python -m app.services.reindex_interviews`；日常使用不需要执行。
