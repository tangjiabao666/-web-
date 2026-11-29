# 校园图书借阅 Web 实验

应用支持馆藏查询、借阅登记、归还和历史记录。前端为 HTML、CSS 和 JavaScript，Java 17 后端用 openGauss JDBC 驱动读写 `campus_library` 数据库。

部署需要 Java 17 或更高版本、Docker Engine 和 Compose。在 Windows PowerShell 中进入仓库目录并运行 `powershell -ExecutionPolicy Bypass -File .\start.ps1`。机器上有多个 JDK 时，可用 `-JavacPath` 指定 Java 17 及以上的 `javac.exe`。

首次启动从 Maven Central 下载并校验 `org.opengauss:opengauss-jdbc:3.0.0`，生成本地 `.env`，编译 Java 并启动 `db` 和 `web`。启动后打开 [校园图书借阅系统](http://127.0.0.1:18080/)，也可查看 [数据库连通状态](http://127.0.0.1:18080/api/health)。

普通 Docker 环境使用 Eclipse Temurin 17 镜像。若已在名为 `database-work-engine` 的 WSL2 发行版中运行 Docker Engine，也可传入 `-WslEngine` 使用该引擎。备用 Java 镜像的构建配方见 `base/Dockerfile`。

数据库在首次初始化时执行 `db/01-schema.sql`，数据保存在 `campus-library-lab_library_data` 卷中。应用账号仅查询四张表并写入借阅表所需字段。索引 `one_active_loan_per_copy` 阻止同一副本同时出现两条未归还记录。

运行 `python verify.py` 可实测 HTTP 接口。测试会建立并归还示例借阅，因此会增加历史记录。Docker Compose 停止后，命名卷仍保存借阅历史。`.env` 中的随机数据库口令由启动脚本在本地生成。
