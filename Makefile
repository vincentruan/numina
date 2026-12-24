# Numina - 家庭资产可视化
# 统一 Make 入口：环境准备 / 本地开发 / 编译构建 / 质量测试 / 数据库迁移 / Docker 发布
#
# 参考 DeerFlow 的 Makefile 组织方式，针对 numina 的 uv + pnpm 双 workspace 结构裁剪：
#   - 服务端：server/ 单 uv workspace，含 backend / agent / scheduler_worker 三个 app
#   - 前端：frontend/ pnpm workspace，含 main / child 两个 app
#   - Docker：docker-compose.yml (标准) / docker-compose.dev.yml (开发) / docker-compose.production.yml (GHCR)
#
# 约定：
#   - 所有 dev-* 目标会阻塞终端（热重载服务），需手动运行，不要由自动化 agent 启动。
#   - Docker 目标默认使用 docker-compose.yml，访问 http://localhost
#   - 服务端命令统一在 server/ 下执行；alembic 在 server/apps/backend/ 下执行。

.DEFAULT_GOAL := help

# ── OS detection ──────────────────────────────────────────────
# GNU make on Windows/MSYS2 hardcodes SHELL to sh.exe and ignores Makefile overrides.
# We detect Windows for conditional recipes, but cannot change SHELL globally.
# dev-all and stop-dev-all explicitly invoke pwsh on Windows.
ifeq ($(OS),Windows_NT)
IS_WIN := 1
else
IS_WIN := 0
endif

# ── 工具与路径变量（可被环境覆盖）──────────────────────────
PYTHON ?= python3
UV     ?= uv
PNPM   ?= pnpm
COMPOSE ?= docker compose

# ── 文件同步工具（优先 rsync，不可用时用 scp）────────────
# 运行时检测 rsync 是否可用，Windows Git Bash 通常没有 rsync
HAS_RSYNC := $(shell command -v rsync 2>/dev/null)
ifdef HAS_RSYNC
SYNC = rsync -avz --progress -e "ssh -p $${DEPLOY_SSH_PORT:-22}"
SYNC_DIR = rsync -avz --progress -e "ssh -p $${DEPLOY_SSH_PORT:-22}"
else
SYNC = scp -P $${DEPLOY_SSH_PORT:-22}
SYNC_DIR = scp -P $${DEPLOY_SSH_PORT:-22} -r
endif
OPENSSL ?= openssl

SERVER_DIR   := server
FRONTEND_DIR := frontend
MAIN_APP     := frontend/apps/main
CHILD_APP    := frontend/apps/child
ALEMBIC_DIR  := $(SERVER_DIR)/apps/backend
DATA_DIR     ?= .numina/data

# ── dev-all 参数默认值 ──────────────────────────────────────────
DB    ?= sqlite
CACHE ?= memory

# 服务端测试 / lint / 类型检查命令（在 SERVER_DIR 下运行）
PYTEST := $(UV) run pytest
RUFF   := $(UV) run ruff
MYPY   := $(UV) run mypy

# ── 部署配置变量（可被环境变量覆盖）──────────────────────────
# DB 选择: sqlite (默认) / mysql / postgres
NUMINA_DB ?= sqlite
# 生产域名（用于 CORS）
NUMINA_DOMAIN ?= localhost
# 邀请码数量
INVITATION_CODE_COUNT ?= 20
# 指定邀请码 (逗号分隔, 优先级高于 INVITATION_CODE_COUNT)
INVITATION_CODES ?=

# ── 本地镜像编译配置 ──────────────────────────────────────
LOCAL_IMAGE_PREFIX ?= numina
LOCAL_IMAGE_TAG ?= latest
DOCKER_PLATFORM ?= linux/amd64
DIST_DIR ?= dist

.PHONY: help help-all help-setup help-dev help-build help-quality help-test help-migrate help-docker help-deploy \
        check install \
        setup setup-keys setup-env setup-env-db setup-data setup-db setup-db-mysql setup-db-postgres setup-invitation-codes \
        setup-learning-data setup-beijing-data setup-os-taxonomy-data \
        dev-backend dev-agent dev-worker dev-frontend dev-child dev-all stop-dev-all \
        build build-main build-child \
        typecheck lint format \
        test test-backend test-agent test-worker test-server test-frontend test-e2e \
        migrate migrate-revision migrate-down migrate-current \
        up down build-docker pull logs logs-backend logs-agent logs-worker logs-frontend ps restart shell up-prod down-prod up-dev down-dev \
        build-local package-images deploy-remote deploy-local \
        deploy deploy-images deploy-dev \
        clean

# ══════════════════════════════════════════════════════════
# Help
# ══════════════════════════════════════════════════════════

# ── Help formatting helpers ──────────────────────────────────────
define help_header
	@echo ""
	@echo "╔═══════════════════════════════════════════════════╗"
	@echo "║         Numina - 家庭资产可视化                   ║"
	@echo "╚═══════════════════════════════════════════════════╝"
	@echo ""
endef

define help_footer
	@echo ""
endef

help:
	$(call help_header)
	@echo "  快速开始:"
	@echo "    make install              安装全部依赖"
	@echo "    make setup                交互式初始化 (密钥 + .env + 数据目录)"
	@echo "    make deploy               构建并部署到本地 Docker"
	@echo "    make dev-all              启动 5 个本地 dev server"
	@echo ""
	@echo "  命令分类 (运行查看详细用法):"
	@echo "    make help-setup           环境准备与初始化"
	@echo "    make help-dev             本地开发 (热重载)"
	@echo "    make help-build           编译构建"
	@echo "    make help-quality         质量检查 (typecheck / lint / format)"
	@echo "    make help-test            测试"
	@echo "    make help-migrate         数据库迁移 (Alembic)"
	@echo "    make help-docker          Docker 容器管理"
	@echo "    make help-deploy          生产部署 (Docker / GHCR / 本地编译)"
	@echo ""
	@echo "  make help-all               显示全部命令"
	@echo "  make help                   显示本概览"
	$(call help_footer)

help-all:
	$(call help_header)
	@$(MAKE) --no-print-directory _help-setup
	@$(MAKE) --no-print-directory _help-dev
	@$(MAKE) --no-print-directory _help-build
	@$(MAKE) --no-print-directory _help-quality
	@$(MAKE) --no-print-directory _help-test
	@$(MAKE) --no-print-directory _help-migrate
	@$(MAKE) --no-print-directory _help-docker
	@$(MAKE) --no-print-directory _help-deploy
	@$(MAKE) --no-print-directory _help-maintenance
	$(call help_footer)

help-setup:
	$(call help_header)
	@$(MAKE) --no-print-directory _help-setup
	$(call help_footer)

help-dev:
	$(call help_header)
	@$(MAKE) --no-print-directory _help-dev
	$(call help_footer)

help-build:
	$(call help_header)
	@$(MAKE) --no-print-directory _help-build
	$(call help_footer)

help-quality:
	$(call help_header)
	@$(MAKE) --no-print-directory _help-quality
	$(call help_footer)

help-test:
	$(call help_header)
	@$(MAKE) --no-print-directory _help-test
	$(call help_footer)

help-migrate:
	$(call help_header)
	@$(MAKE) --no-print-directory _help-migrate
	$(call help_footer)

help-docker:
	$(call help_header)
	@$(MAKE) --no-print-directory _help-docker
	$(call help_footer)

help-deploy:
	$(call help_header)
	@$(MAKE) --no-print-directory _help-deploy
	$(call help_footer)

# ── Internal help targets (prefixed with _) ────────────────────────

_help-setup:
	@echo "┌───────────────────────────────────────────────────┐"
	@echo "│  环境准备与初始化                                   │"
	@echo "└───────────────────────────────────────────────────┘"
	@echo ""
	@echo "  基础:"
	@echo "    make check                    检查 uv / pnpm / docker 等依赖工具"
	@echo "    make install                  安装服务端 (uv sync) + 前端 (pnpm install) 依赖"
	@echo ""
	@echo "  首次部署 (按顺序执行):"
	@echo "    make setup                    交互式一键初始化 (密钥 + .env + 数据目录 + 邀请码)"
	@echo ""
	@echo "  分步初始化:"
	@echo "    make setup-keys               生成安全密钥 (SECRET_KEY, 加密密钥等)"
	@echo "    make setup-env                从模板生成 .env 配置文件"
	@echo "    make setup-env-db             切换部署模式:"
	@echo "                                    production — PostgreSQL + 可选 Redis"
	@echo "                                    dev        — SQLite, 无 Redis"
	@echo "                                  用法: make setup-env-db NUMINA_DB_MODE=production"
	@echo "    make setup-data               创建数据目录 (.numina/data/{db,uploads})"
	@echo "    make setup-db                 初始化数据库 (默认 SQLite)"
	@echo "                                  用法: make setup-db NUMINA_DB=postgres"
	@echo "                                        make setup-db NUMINA_DB=mysql"
	@echo "    make setup-db-postgres        启动 PostgreSQL 容器并初始化 (含 deerflow 库)"
	@echo "    make setup-db-mysql           启动 MySQL 容器并初始化"
	@echo ""
	@echo "  邀请码:"
	@echo "    make setup-invitation-codes   随机生成邀请码 (默认 20 个)"
	@echo "                                  指定数量: INVITATION_CODE_COUNT=5 make setup-invitation-codes"
	@echo "                                  指定内容: INVITATION_CODES=A,B,C make setup-invitation-codes"
	@echo ""
	@echo "  学习知识图谱数据:"
	@echo "    make setup-learning-data      下载全部学习知识图谱数据 (os-taxonomy + beijing)"
	@echo "    make setup-beijing-data       下载 os-taxonomy-beijing 中文知识图谱"
	@echo "    make setup-os-taxonomy-data   初始化 os-taxonomy 上游知识图谱子模块"

_help-dev:
	@echo "┌───────────────────────────────────────────────────┐"
	@echo "│  本地开发 (热重载，阻塞终端，手动运行)                │"
	@echo "└───────────────────────────────────────────────────┘"
	@echo ""
	@echo "  单个服务:"
	@echo "    make dev-backend              后端 API        :8000"
	@echo "    make dev-agent                AI agent        :8001"
	@echo "    make dev-worker               调度 worker     :8002"
	@echo "    make dev-frontend             主端 (成人)     :5173"
	@echo "    make dev-child                子端 (儿童)     :5174"
	@echo ""
	@echo "  全部服务:"
	@echo "    make dev-all                  同时启动以上 5 个 dev server"
	@echo "    make stop-dev-all             停止全部 dev server (按端口查找并终止)"
	@echo ""
	@echo "  dev-all 参数 (均可选，大小写不敏感):"
	@echo ""
	@echo "    MODE=<value>                  启动方式"
	@echo "      tmux    (默认)              tmux 分屏 (上三下二布局)"
	@echo "      term                        独立终端窗口 (macOS Terminal / iTerm2)"
	@echo "      bg                          后台运行，日志输出到文件"
	@echo ""
	@echo "    LOG=<0|1>                     Python 服务日志 (默认 0)"
	@echo "      0       (默认)              控制台输出"
	@echo "      1                           写入 server/.dev-logs/{backend,agent,worker}.log"
	@echo ""
	@echo "    DB=<value>                    数据库类型 (默认 sqlite)"
	@echo "      sqlite  (默认)              SQLite, 零配置"
	@echo "      pgsql                       PostgreSQL (需已有实例，端口 5432)"
	@echo ""
	@echo "    CACHE=<value>                 缓存后端 (默认 memory)"
	@echo "      memory  (默认)              进程内内存缓存"
	@echo "      redis                       Redis (需已有实例，端口 6379)"
	@echo ""
	@echo "  示例:"
	@echo "    make dev-all                                         # 默认 tmux + sqlite + memory"
	@echo "    make dev-all MODE=bg LOG=1                           # 后台 + 日志文件"
	@echo "    make dev-all DB=pgsql CACHE=redis                    # PostgreSQL + Redis"
	@echo "    make dev-all MODE=BG LOG=1 DB=PGSQL CACHE=REDIS      # 参数大小写不敏感"
	@echo ""
	@echo "  tmux 布局 (上三下二):"
	@echo "    ┌──────────┬──────────┬──────────┐"
	@echo "    │ backend  │  agent   │  worker  │"
	@echo "    │  :8000   │  :8001   │  :8002   │"
	@echo "    ├───────────┴────┬─────┴──────────┤"
	@echo "    │   frontend     │     child      │"
	@echo "    │    :5173       │     :5174      │"
	@echo "    └────────────────┴────────────────┘"

_help-build:
	@echo "┌───────────────────────────────────────────────────┐"
	@echo "│  编译构建                                          │"
	@echo "└───────────────────────────────────────────────────┘"
	@echo ""
	@echo "    make build                    构建主端 + 子端 (生产产物)"
	@echo "    make build-main               仅构建主端 (frontend/apps/main)"
	@echo "    make build-child              仅构建子端 (frontend/apps/child)"
	@echo ""
	@echo "  Docker 镜像构建:"
	@echo "    make build-docker             构建 docker-compose.yml 中的全部镜像"
	@echo "    make build-local              本地编译生产镜像"
	@echo "                                  交叉编译: DOCKER_PLATFORM=linux/amd64 make build-local"
	@echo "                                  自定义标签: LOCAL_IMAGE_TAG=v1.0 make build-local"
	@echo "    make package-images           打包镜像 → dist/images.tar.gz (传输到服务器)"

_help-quality:
	@echo "┌───────────────────────────────────────────────────┐"
	@echo "│  质量检查                                          │"
	@echo "└───────────────────────────────────────────────────┘"
	@echo ""
	@echo "    make typecheck                前端 vue-tsc 类型检查 (主端 + 子端)"
	@echo "    make lint                     前端 ESLint + 服务端 ruff check"
	@echo "    make format                   服务端 ruff format + 前端 prettier"

_help-test:
	@echo "┌───────────────────────────────────────────────────┐"
	@echo "│  测试                                              │"
	@echo "└───────────────────────────────────────────────────┘"
	@echo ""
	@echo "  全部:"
	@echo "    make test                     服务端 pytest + 前端 vitest"
	@echo ""
	@echo "  服务端 (pytest):"
	@echo "    make test-server              服务端全部测试 (tests/)"
	@echo "    make test-backend             后端套件 (tests/backend)"
	@echo "    make test-agent               AI agent 套件 (tests/agent)"
	@echo "    make test-worker              调度 worker 套件 (tests/scheduler_worker)"
	@echo ""
	@echo "  前端 (vitest):"
	@echo "    make test-frontend            主端 + 子端"
	@echo ""
	@echo "  E2E:"
	@echo "    make test-e2e                 Playwright E2E 回归 (基于 Docker)"

_help-migrate:
	@echo "┌───────────────────────────────────────────────────┐"
	@echo "│  数据库迁移 (Alembic, backend 专属)                  │"
	@echo "└───────────────────────────────────────────────────┘"
	@echo ""
	@echo "    make migrate                        alembic upgrade head (应用全部迁移)"
	@echo "    make migrate-current                查看当前迁移版本"
	@echo "    make migrate-revision m=\"描述\"      生成新迁移 (autogenerate)"
	@echo "    make migrate-down                   回退一步 (downgrade -1)"

_help-docker:
	@echo "┌───────────────────────────────────────────────────┐"
	@echo "│  Docker 容器管理                                    │"
	@echo "└───────────────────────────────────────────────────┘"
	@echo ""
	@echo "  标准模式 (docker-compose.yml, PostgreSQL + Redis):"
	@echo "    make up                       构建并启动全部服务"
	@echo "    make down                     停止并移除容器"
	@echo ""
	@echo "  开发模式 (docker-compose.dev.yml, SQLite, 无 Redis):"
	@echo "    make up-dev                   开发模式启动 (快速验证)"
	@echo "    make down-dev                 停止开发容器"
	@echo ""
	@echo "  生产模式 (docker-compose.production.yml, GHCR 镜像):"
	@echo "    make up-prod                  拉取 GHCR 镜像并启动"
	@echo "    make down-prod                停止 production 容器"
	@echo ""
	@echo "  通用管理:"
	@echo "    make pull                     拉取外部镜像 (nginx / postgres / redis)"
	@echo "    make ps                       查看容器状态"
	@echo "    make restart                  重启全部服务"
	@echo "    make shell                    进入 backend 容器 shell"
	@echo ""
	@echo "  日志:"
	@echo "    make logs                     跟踪全部日志"
	@echo "    make logs-backend             跟踪后端日志"
	@echo "    make logs-agent               跟踪 agent 日志"
	@echo "    make logs-worker              跟踪 worker 日志"
	@echo "    make logs-frontend            跟踪前端日志 (主端 + 子端)"

_help-deploy:
	@echo "┌───────────────────────────────────────────────────┐"
	@echo "│  生产部署                                          │"
	@echo "└───────────────────────────────────────────────────┘"
	@echo ""
	@echo "  方式一: 本地构建部署 (默认):"
	@echo "    make deploy                   本地构建 + 健康检查 + 邀请码初始化"
	@echo ""
	@echo "  方式二: 拉取预构建镜像 (默认 GHCR):"
	@echo "    make deploy-images            拉取镜像并部署"
	@echo "                                  自定义镜像: BACKEND_IMAGE=xxx make deploy-images"
	@echo ""
	@echo "  方式三: 本地编译 + 远程部署 (CI 额度不足时):"
	@echo "    make build-local              本地编译全部 Docker 镜像"
	@echo "    make package-images           打包为 dist/images.tar.gz"
	@echo "    make deploy-remote            传输到远程服务器并部署"
	@echo "    make deploy-local             一键: build-local + package + deploy-remote"
	@echo ""
	@echo "  开发模式部署:"
	@echo "    make deploy-dev               SQLite + 放宽安全检查 + 种子数据"
	@echo "                                  测试账号: demouser/DemoPass123"
	@echo ""
	@echo "  配置变量:"
	@echo "    NUMINA_DOMAIN                 生产域名 (用于 CORS, 默认 localhost)"
	@echo "    LOCAL_IMAGE_PREFIX            本地镜像前缀 (默认 numina)"
	@echo "    LOCAL_IMAGE_TAG               本地镜像标签 (默认 latest)"
	@echo "    DOCKER_PLATFORM               目标平台 (如 linux/amd64)"

_help-maintenance:
	@echo "┌───────────────────────────────────────────────────┐"
	@echo "│  维护                                              │"
	@echo "└───────────────────────────────────────────────────┘"
	@echo ""
	@echo "    make clean                    清理构建产物与缓存 (不动 node_modules / 数据)"

# ══════════════════════════════════════════════════════════
# 环境准备
# ══════════════════════════════════════════════════════════
check:
	@echo "检查依赖工具..."
	@command -v $(UV) >/dev/null 2>&1 && echo "  ✓ uv: $$($(UV) --version)" || { echo "  ✗ uv 未安装 (https://docs.astral.sh/uv/)"; exit 1; }
	@command -v $(PNPM) >/dev/null 2>&1 && echo "  ✓ pnpm: $$($(PNPM) --version)" || { echo "  ✗ pnpm 未安装 (npm i -g pnpm)"; exit 1; }
	@command -v $(PYTHON) >/dev/null 2>&1 && echo "  ✓ python: $$($(PYTHON) --version)" || echo "  ⚠ python3 未找到"
	@command -v docker >/dev/null 2>&1 && echo "  ✓ docker: $$(docker --version)" || echo "  ⚠ docker 未安装 (Docker 相关目标将不可用)"
	@echo "✓ 依赖检查完成"

install:
	@echo "安装服务端依赖 (uv sync，含 backend/agent/worker + dev group)..."
	@cd $(SERVER_DIR) && $(UV) sync --extra backend --extra agent --extra worker --all-groups
	@echo "安装前端依赖 (pnpm install)..."
	@cd $(FRONTEND_DIR) && $(PNPM) install
	@echo "✓ 全部依赖安装完成"

# ══════════════════════════════════════════════════════════
# 初始化部署 (首次部署)
# ══════════════════════════════════════════════════════════

setup-keys:
	@echo "生成安全密钥..."
	@command -v $(OPENSSL) >/dev/null 2>&1 || { echo "✗ openssl 未安装"; exit 1; }
	@command -v $(PYTHON) >/dev/null 2>&1 || { echo "✗ python3 未安装"; exit 1; }
	@$(PYTHON) -c "from cryptography.fernet import Fernet" 2>/dev/null || \
		{ echo "安装 cryptography 库..."; pip3 install cryptography --quiet; }
	@echo "  SECRET_KEY=$$($(OPENSSL) rand -hex 32)"
	@echo "  ALTCHA_HMAC_KEY=$$($(OPENSSL) rand -hex 32)"
	@echo "  AI_ENCRYPTION_KEY=$$($(PYTHON) -c 'from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())')"
	@echo "  STORAGE_ENCRYPTION_KEY=$$($(PYTHON) -c 'from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())')"
	@echo "  CONSENT_KEK=$$($(PYTHON) -c 'from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())')"
	@echo "  STATEMENT_MERCHANT_TOKEN_KEY=$$($(OPENSSL) rand -hex 32)"
	@echo "✓ 密钥生成完成"

setup-env:
	@echo "配置环境变量..."
	@if [ -f .env ]; then \
		echo ".env 已存在，检查必要配置..."; \
		$(MAKE) _validate-env; \
	else \
		echo "从模板创建 .env..."; \
		$(MAKE) _create-env; \
	fi

_create-env:
	@command -v $(OPENSSL) >/dev/null 2>&1 || { echo "✗ openssl 未安装"; exit 1; }
	@command -v $(PYTHON) >/dev/null 2>&1 || { echo "✗ python3 未安装"; exit 1; }
	@$(PYTHON) -c "from cryptography.fernet import Fernet" 2>/dev/null || \
		{ echo "安装 cryptography 库..."; pip3 install cryptography --quiet; }
	@$(PYTHON) scripts/generate_env.py --domain $(NUMINA_DOMAIN)
	@echo "✓ .env 已创建"

_validate-env:
	@NEED_UPDATE=0; \
	if ! grep -q "^SECRET_KEY=." .env || grep -q "^SECRET_KEY=your-secret-key" .env; then \
		echo "⚠ SECRET_KEY 需要配置"; \
		SECRET_KEY=$$($(OPENSSL) rand -hex 32); \
		if grep -q "^SECRET_KEY=" .env; then \
			sed -i.bak "s/^SECRET_KEY=.*/SECRET_KEY=$$SECRET_KEY/" .env; \
		else \
			echo "SECRET_KEY=$$SECRET_KEY" >> .env; \
		fi; \
		NEED_UPDATE=1; \
	fi; \
	if ! grep -q "^ALTCHA_HMAC_KEY=." .env || grep -q "^ALTCHA_HMAC_KEY=$$" .env; then \
		echo "⚠ ALTCHA_HMAC_KEY 需要配置"; \
		ALTCHA_HMAC_KEY=$$($(OPENSSL) rand -hex 32); \
		if grep -q "^ALTCHA_HMAC_KEY=" .env; then \
			sed -i.bak "s/^ALTCHA_HMAC_KEY=.*/ALTCHA_HMAC_KEY=$$ALTCHA_HMAC_KEY/" .env; \
		else \
			echo "ALTCHA_HMAC_KEY=$$ALTCHA_HMAC_KEY" >> .env; \
		fi; \
		NEED_UPDATE=1; \
	fi; \
	if ! $(PYTHON) -c "from cryptography.fernet import Fernet; Fernet('$$(grep "^AI_ENCRYPTION_KEY=" .env 2>/dev/null | cut -d= -f2-)'.encode())" 2>/dev/null; then \
		echo "⚠ AI_ENCRYPTION_KEY 无效或未配置（需要 Fernet 格式）"; \
		AI_ENCRYPTION_KEY=$$($(PYTHON) -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"); \
		if grep -q "^AI_ENCRYPTION_KEY=" .env; then \
			sed -i.bak "s|^AI_ENCRYPTION_KEY=.*|AI_ENCRYPTION_KEY=$$AI_ENCRYPTION_KEY|" .env; \
		else \
			echo "AI_ENCRYPTION_KEY=$$AI_ENCRYPTION_KEY" >> .env; \
		fi; \
		NEED_UPDATE=1; \
	fi; \
	if ! grep -q "^STORAGE_ENCRYPTION_KEY=." .env || grep -q "^STORAGE_ENCRYPTION_KEY=$$" .env; then \
		echo "⚠ STORAGE_ENCRYPTION_KEY 需要配置"; \
		STORAGE_ENCRYPTION_KEY=$$($(PYTHON) -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"); \
		if grep -q "^STORAGE_ENCRYPTION_KEY=" .env; then \
			sed -i.bak "s/^STORAGE_ENCRYPTION_KEY=.*/STORAGE_ENCRYPTION_KEY=$$STORAGE_ENCRYPTION_KEY/" .env; \
		else \
			echo "STORAGE_ENCRYPTION_KEY=$$STORAGE_ENCRYPTION_KEY" >> .env; \
		fi; \
		NEED_UPDATE=1; \
	fi; \
	if ! $(PYTHON) -c "from cryptography.fernet import Fernet; Fernet('$$(grep "^CONSENT_KEK=" .env 2>/dev/null | cut -d= -f2-)'.encode())" 2>/dev/null; then \
		echo "⚠ CONSENT_KEK 无效或未配置（需要 Fernet 格式）"; \
		CONSENT_KEK=$$($(PYTHON) -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"); \
		if grep -q "^CONSENT_KEK=" .env; then \
			sed -i.bak "s/^CONSENT_KEK=.*/CONSENT_KEK=$$CONSENT_KEK/" .env; \
		else \
			echo "CONSENT_KEK=$$CONSENT_KEK" >> .env; \
		fi; \
		NEED_UPDATE=1; \
	fi; \
	if ! grep -q "^STATEMENT_MERCHANT_TOKEN_KEY=." .env; then \
		echo "⚠ STATEMENT_MERCHANT_TOKEN_KEY 需要配置"; \
		STATEMENT_MERCHANT_TOKEN_KEY=$$($(OPENSSL) rand -hex 32); \
		if grep -q "^STATEMENT_MERCHANT_TOKEN_KEY=" .env; then \
			sed -i.bak "s/^STATEMENT_MERCHANT_TOKEN_KEY=.*/STATEMENT_MERCHANT_TOKEN_KEY=$$STATEMENT_MERCHANT_TOKEN_KEY/" .env; \
		else \
			echo "STATEMENT_MERCHANT_TOKEN_KEY=$$STATEMENT_MERCHANT_TOKEN_KEY" >> .env; \
		fi; \
		NEED_UPDATE=1; \
	fi; \
	if [ "$$NEED_UPDATE" = "1" ]; then \
		echo "✓ .env 已更新"; \
	else \
		echo "✓ .env 配置完整"; \
	fi

# ── 部署模式切换 ──────────────────────────────────────────
# 自动检测当前 .env 的部署模式, 交互式选择新模式
# 用法: make setup-env-db [NUMINA_DB_MODE=production|dev]
#
# 模式列表:
#   production    标准部署 (PostgreSQL + 可选 Redis)
#   dev           开发部署 (SQLite, 无 Redis)

setup-env-db:
	@CURRENT_MODE=$$( \
		if [ -f .env ]; then \
			DB_URL=$$(grep '^DATABASE_URL=' .env 2>/dev/null | head -1 | cut -d= -f2-); \
			if echo "$$DB_URL" | grep -q 'sqlite'; then echo "dev"; \
			else echo "production"; fi; \
		else echo "none"; fi \
	); \
	echo ""; \
	echo "═══════════════════════════════════════════════"; \
	echo "  Numina 部署模式切换"; \
	echo "═══════════════════════════════════════════════"; \
	echo ""; \
	echo "当前模式: $$CURRENT_MODE"; \
	echo ""; \
	echo "可用模板:"; \
	echo "  1) production — 标准部署 (PostgreSQL + 可选 Redis)"; \
	echo "  2) dev        — 开发部署 (SQLite, 无 Redis)"; \
	echo "  3) 保持当前 ($$CURRENT_MODE)"; \
	echo ""; \
	if [ -n "$(NUMINA_DB_MODE)" ]; then \
		CHOSEN="$(NUMINA_DB_MODE)"; \
		echo "使用 NUMINA_DB_MODE=$$CHOSEN"; \
	else \
		read -p "选择 [1-3] (默认 3): " NUM; \
		NUM=$${NUM:-3}; \
		case "$$NUM" in \
			1) CHOSEN="production" ;; \
			2) CHOSEN="dev" ;; \
			*) CHOSEN="$$CURRENT_MODE" ;; \
		esac; \
	fi; \
	echo ""; \
	TEMPLATE=".env.examples/.env.$$CHOSEN"; \
	if [ ! -f "$$TEMPLATE" ]; then \
		echo "✗ 模板不存在: $$TEMPLATE"; \
		echo "  可用模板: $$(ls .env.examples/.env.* 2>/dev/null | xargs -I{} basename {} | tr '\n' ' ')"; \
		exit 1; \
	fi; \
	if [ -f .env ]; then \
		cp .env .env.bak; \
		echo "已备份当前 .env → .env.bak"; \
	fi; \
	cp "$$TEMPLATE" .env; \
	echo "✓ 根 .env 已切换为: $$CHOSEN"; \
	echo ""; \
	\
	# server/.env 处理 (dev 模式需要同步)
	case "$$CHOSEN" in \
		dev) \
			SERVER_TEMPLATE=".env.examples/server.env.dev"; \
			if [ -f "$$SERVER_TEMPLATE" ]; then \
				if [ -f server/.env ]; then cp server/.env server/.env.bak; fi; \
				cp "$$SERVER_TEMPLATE" server/.env; \
				echo "✓ server/.env 已切换为对应模板"; \
			fi; \
			;; \
		production) \
			echo "ℹ 标准部署模式: 容器使用根 .env, 本地开发请另配 server/.env"; \
			;; \
	esac; \
	echo ""; \
	echo "═══════════════════════════════════════════════"; \
	echo "  ⚠ 请检查 .env 中的安全密钥 (CHANGE_ME_*) 并替换为随机值"; \
	echo "  提示: make setup-env 可自动生成安全密钥"; \
	echo "═══════════════════════════════════════════════"

setup-data:
	@echo "创建数据目录..."
	@mkdir -p $(DATA_DIR)/db $(DATA_DIR)/uploads
	@echo "✓ 数据目录已创建: $(DATA_DIR)"

setup-db:
	@echo "初始化数据库 ($(NUMINA_DB))..."
	@if [ "$(NUMINA_DB)" = "sqlite" ]; then \
		echo "使用 SQLite (默认)"; \
		echo "数据库路径: $(DATA_DIR)/db/numina.db"; \
		echo "✓ SQLite 数据库将在首次启动时自动创建"; \
	elif [ "$(NUMINA_DB)" = "mysql" ]; then \
		$(MAKE) setup-db-mysql; \
	elif [ "$(NUMINA_DB)" = "postgres" ]; then \
		$(MAKE) setup-db-postgres; \
	else \
		echo "✗ 未知数据库类型: $(NUMINA_DB)"; \
		echo "  可选: sqlite (默认) / mysql / postgres"; \
		exit 1; \
	fi

setup-db-mysql:
	@echo "启动 MySQL 容器..."
	@$(COMPOSE) --profile mysql up -d mysql
	@echo "等待 MySQL 就绪..."
	@for i in $$(seq 1 30); do \
		if $(COMPOSE) exec -T mysql mysqladmin ping -h localhost >/dev/null 2>&1; then \
			echo "✓ MySQL 已就绪"; \
			echo "  连接字符串: mysql://numina:numinapass@numina-mysql:3306/numina"; \
			echo ""; \
			echo "请将以下内容添加到 .env:"; \
			echo "  DATABASE_URL=mysql+pymysql://numina:numinapass@numina-mysql:3306/numina"; \
			exit 0; \
		fi; \
		sleep 1; \
	done
	@echo "✗ MySQL 启动超时"
	@exit 1

setup-db-postgres:
	@echo "启动 PostgreSQL 容器..."
	@$(COMPOSE) --profile postgres up -d postgres
	@echo "等待 PostgreSQL 就绪..."
	@for i in $$(seq 1 30); do \
		if $(COMPOSE) exec -T postgres pg_isready -U numina >/dev/null 2>&1; then \
			echo "✓ PostgreSQL 已就绪"; \
			echo "创建 deerflow 数据库..."; \
			$(COMPOSE) exec -T postgres psql -U numina -d postgres -c "CREATE DATABASE deerflow;" 2>/dev/null || echo "  deerflow 数据库已存在"; \
			echo ""; \
			echo "请将以下内容添加到 .env:"; \
			echo "  DATABASE_URL=postgresql+psycopg://numina:numinapass@numina-postgres:5432/numina"; \
			echo ""; \
			echo "DeerFlow checkpoint 使用独立数据库:"; \
			echo "  DEERFLOW_DB_URL=postgresql+asyncpg://numina:numinapass@numina-postgres:5432/deerflow"; \
			exit 0; \
		fi; \
		sleep 1; \
	done
	@echo "✗ PostgreSQL 启动超时"
	@exit 1

setup-invitation-codes:
	@if [ -n "$(INVITATION_CODES)" ]; then \
		echo "创建指定邀请码: $(INVITATION_CODES)"; \
		$(COMPOSE) exec -T backend $(UV) run --no-dev python scripts/family_invitation_codes.py generate --codes "$(INVITATION_CODES)"; \
	else \
		echo "随机生成 $(INVITATION_CODE_COUNT) 个邀请码..."; \
		$(COMPOSE) exec -T backend $(UV) run --no-dev python scripts/family_invitation_codes.py generate --count $(INVITATION_CODE_COUNT); \
	fi
	@echo ""
	@echo "当前邀请码列表:"
	@$(COMPOSE) exec -T backend $(UV) run --no-dev python scripts/family_invitation_codes.py list
	@echo ""
	@echo "✓ 邀请码已生成 (新用户注册时需要)"

# ── 学习知识图谱数据 ──────────────────────────────────────────
OS_TAXONOMY_BEIJING_REPO ?= https://github.com/luw2007/os-taxonomy-beijing.git
OS_TAXONOMY_BEIJING_DIR  := $(SERVER_DIR)/data/os-taxonomy-beijing
OS_TAXONOMY_SUBMODULE    := .claude/skills/learning-content-translate/references/os-taxonomy

setup-learning-data: setup-beijing-data setup-os-taxonomy-data

setup-beijing-data:
	@echo "下载 os-taxonomy-beijing 中文知识图谱数据..."
	@if [ -d "$(OS_TAXONOMY_BEIJING_DIR)/.git" ]; then \
		echo "  已存在，拉取最新..."; \
		cd $(OS_TAXONOMY_BEIJING_DIR) && git pull --ff-only; \
	elif [ -d "$(OS_TAXONOMY_BEIJING_DIR)" ]; then \
		echo "  目录已存在但不是 git 仓库，删除后重新克隆..."; \
		rm -rf $(OS_TAXONOMY_BEIJING_DIR); \
		git clone --depth 1 $(OS_TAXONOMY_BEIJING_REPO) $(OS_TAXONOMY_BEIJING_DIR); \
	else \
		mkdir -p $(SERVER_DIR)/data; \
		git clone --depth 1 $(OS_TAXONOMY_BEIJING_REPO) $(OS_TAXONOMY_BEIJING_DIR); \
	fi
	@echo ""
	@echo "验证数据文件..."
	@for f in topics.zh.json cn-topics.json dependencies.zh.json cn-dependencies.json cn-bridge-dependencies.json clusters.zh.json cn-curriculum-standards.json; do \
		if [ -f "$(OS_TAXONOMY_BEIJING_DIR)/data/$$f" ]; then \
			echo "  ✓ $$f"; \
		else \
			echo "  ✗ $$f (缺失)"; \
		fi; \
	done
	@echo ""
	@echo "✓ os-taxonomy-beijing 数据已就绪"
	@echo "  使用: cd server && uv run python scripts/seed_learning_topics.py --source beijing"
	@echo ""
	@echo "生成 dedup_mapping.json (mt_/mtc_ 重叠去重映射)..."
	@cd $(SERVER_DIR) && uv run python scripts/generate_dedup_mapping.py

setup-os-taxonomy-data:
	@echo "初始化 os-taxonomy 上游知识图谱子模块..."
	@if [ -f "$(OS_TAXONOMY_SUBMODULE)/topics.json" ]; then \
		echo "  子模块数据已存在"; \
	else \
		git submodule update --init -- $(OS_TAXONOMY_SUBMODULE); \
	fi
	@echo ""
	@echo "验证数据文件..."
	@for f in topics.json dependencies.json clusters.json; do \
		if [ -f "$(OS_TAXONOMY_SUBMODULE)/data/$$f" ]; then \
			echo "  ✓ $$f"; \
		elif [ -f "server/packages/os_taxonomy/$$f" ]; then \
			echo "  ✓ $$f (已内置于 packages/os_taxonomy/)"; \
		else \
			echo "  ✗ $$f (缺失)"; \
		fi; \
	done
	@echo ""
	@echo "✓ os-taxonomy 数据已就绪"
	@echo "  使用: cd server && uv run python scripts/seed_learning_topics.py"

seed-questions:
	@echo "从模板生成题目到题库..."
	cd server && uv run python -m apps.backend.scripts.seed_questions

setup: setup-data setup-env setup-db setup-learning-data
	@echo ""
	@echo "========================================"
	@echo "       Numina 初始化完成"
	@echo "========================================"
	@echo ""
	@echo "下一步:"
	@echo "  1. 编辑 .env 配置域名和数据库连接 (如使用 MySQL/PostgreSQL)"
	@echo "  2. 启动服务: make up"
	@echo "  3. 生成邀请码: make setup-invitation-codes"
	@echo ""

# ══════════════════════════════════════════════════════════
# 本地开发 (热重载服务，阻塞终端)
# ══════════════════════════════════════════════════════════

# 依赖检查：复用 install，uv sync / pnpm install 幂等，已同步时秒级完成
dev-backend: install
	@cd $(SERVER_DIR) && $(UV) run uvicorn apps.backend.app.main:app --host 0.0.0.0 --reload --port 8000

dev-agent: install
	@cd $(SERVER_DIR) && $(UV) run uvicorn apps.agent.app.main:app --host 0.0.0.0 --reload --port 8001

dev-worker: install
	@cd $(SERVER_DIR) && $(UV) run uvicorn apps.scheduler_worker.main:app --host 0.0.0.0 --reload --port 8002

dev-frontend: install
	@cd $(MAIN_APP) && $(PNPM) dev --host 0.0.0.0

dev-child: install
	@cd $(CHILD_APP) && $(PNPM) dev --host 0.0.0.0

dev-all:
ifeq ($(IS_WIN),1)
	@pwsh -NoProfile -Command "$$env:MODE='$(MODE)'; $$env:LOG='$(LOG)'; $$env:DB='$(DB)'; $$env:CACHE='$(CACHE)'; & scripts/dev/dev-all.ps1"
else
	@MODE="$(MODE)" LOG="$(LOG)" DB="$(DB)" CACHE="$(CACHE)" bash scripts/dev/dev-all.sh
endif

stop-dev-all:
ifeq ($(IS_WIN),1)
	@pwsh -NoProfile -File scripts/dev/stop-dev-all.ps1
else
	@echo "停止全部 dev server (端口 8000/8001/8002/5173/5174)..."
	@if command -v tmux >/dev/null 2>&1; then \
	  if tmux has-session -t numina-dev 2>/dev/null; then \
	    echo "  终止 tmux session 'numina-dev'..."; \
	    tmux kill-session -t numina-dev 2>/dev/null || true; \
	  else \
	    for w in $$(tmux list-windows -a -F '#{session_name}:#{window_index} #{window_name}' 2>/dev/null | grep ' numina-dev$$' | awk '{print $$1}'); do \
	      echo "  终止 tmux window '$$w'..."; \
	      tmux kill-window -t "$$w" 2>/dev/null || true; \
	    done; \
	  fi; \
	  sleep 1; \
	fi
	@found=0; bad=0; \
	my_pgid=$$(ps -o pgid= -p $$$$ 2>/dev/null | tr -d ' '); \
	for port in 8000 8001 8002 5173 5174; do \
	  pid=$$(lsof -tiTCP:$$port -sTCP:LISTEN -P -n 2>/dev/null | head -1); \
	  [ -z "$$pid" ] && continue; \
	  cmdline=$$(ps -p $$pid -o args= 2>/dev/null || echo ""); \
	  case $$port in \
	    8000|8001|8002) expect="uvicorn"; venv_path="numina/server/.venv" ;; \
	    5173|5174)      expect="vite";    venv_path="" ;; \
	    *)              expect="";        venv_path="" ;; \
	  esac; \
	  matched=0; \
	  case "$$cmdline" in *$$expect*) matched=1 ;; esac; \
	  if [ $$matched -eq 0 ] && [ -n "$$venv_path" ]; then \
	    case "$$cmdline" in *$$venv_path*) matched=1 ;; esac; \
	  fi; \
	  if [ $$matched -eq 0 ]; then \
	    cpid=$$pid; \
	    while true; do \
	      ppid=$$(ps -o ppid= -p $$cpid 2>/dev/null | tr -d ' ' || true); \
	      [ -z "$$ppid" ] || [ "$$ppid" = "0" ] || [ "$$ppid" = "1" ] && break; \
	      pc=$$(ps -p $$ppid -o args= 2>/dev/null || true); \
	      case "$$pc" in *$$expect*) matched=1; break ;; esac; \
	      cpid=$$ppid; \
	    done; \
	  fi; \
	  if [ $$matched -eq 0 ]; then \
	    echo "⚠ 端口 $$port 无法自动识别 (PID $$pid):"; \
	    echo "    $$cmdline"; \
	    echo "    预期: $$expect (numina dev server)"; \
	    bad=1; continue; \
	  fi; \
	  found=1; \
	  pgid=$$(ps -o pgid= -p $$pid 2>/dev/null | tr -d ' '); \
	  if [ -n "$$pgid" ] && [ "$$pgid" != "0" ] && [ "$$pgid" != "1" ] && [ "$$pgid" != "$$my_pgid" ]; then \
	    echo "  端口 $$port: 终止进程组 $$pgid (PID $$pid) ✓"; \
	    kill -9 -$$pgid 2>/dev/null || true; \
	  else \
	    echo "  端口 $$port: 终止进程树 (PID $$pid) ✓"; \
	    kill -9 $$pid 2>/dev/null || true; \
	    pkill -9 -P $$pid 2>/dev/null || true; \
	  fi; \
	done; \
	sleep 0.5; \
	stale=0; \
	for port in 8000 8001 8002 5173 5174; do \
	  pid=$$(lsof -tiTCP:$$port -sTCP:LISTEN -P -n 2>/dev/null | head -1); \
	  if [ -n "$$pid" ]; then \
	    pgid=$$(ps -o pgid= -p $$pid 2>/dev/null | tr -d ' '); \
	    if [ -n "$$pgid" ] && [ "$$pgid" != "0" ] && [ "$$pgid" != "1" ] && [ "$$pgid" != "$$my_pgid" ]; then \
	      kill -9 -$$pgid 2>/dev/null || true; \
	    else \
	      kill -9 $$pid 2>/dev/null || true; \
	      pkill -9 -P $$pid 2>/dev/null || true; \
	    fi; \
	    echo "  端口 $$port: 清理残留进程 (PID $$pid) ✓"; \
	    stale=1; \
	  fi; \
	done; \
	if [ $$bad -eq 1 ]; then \
	  echo "⚠ 部分端口未能自动识别"; \
	  exit 1; \
	elif [ $$stale -eq 1 ]; then \
	  echo "⚠ 部分端口残留进程已强制清理"; \
	  exit 1; \
	elif [ $$found -eq 1 ]; then \
	  echo "✓ 全部 dev server 已停止"; \
	else \
	  echo "✓ 没有运行中的 dev server"; \
	fi
endif

# ══════════════════════════════════════════════════════════
# 编译 / 构建
# ══════════════════════════════════════════════════════════
build: build-main build-child

build-main:
	@echo "构建主端 (frontend/apps/main)..."
	@cd $(MAIN_APP) && $(PNPM) build

build-child:
	@echo "构建子端 (frontend/apps/child)..."
	@cd $(CHILD_APP) && $(PNPM) build

# ══════════════════════════════════════════════════════════
# 质量检查
# ══════════════════════════════════════════════════════════
typecheck:
	@echo "主端 typecheck..."
	@cd $(MAIN_APP) && $(PNPM) typecheck && $(PNPM) typecheck:test
	@echo "子端 typecheck..."
	@cd $(CHILD_APP) && $(PNPM) typecheck

lint:
	@echo "前端 ESLint (主端 + 子端)..."
	@cd $(MAIN_APP) && $(PNPM) lint
	@cd $(CHILD_APP) && $(PNPM) lint
	@echo "服务端 ruff check..."
	@cd $(SERVER_DIR) && $(RUFF) check apps/ packages/

format:
	@echo "服务端 ruff format..."
	@cd $(SERVER_DIR) && $(RUFF) format apps/ packages/
	@echo "前端 prettier..."
	@cd $(MAIN_APP) && $(PNPM) format
	@cd $(CHILD_APP) && $(PNPM) format

# ══════════════════════════════════════════════════════════
# 测试
# ══════════════════════════════════════════════════════════
test: test-backend test-frontend

test-backend:
	@cd $(SERVER_DIR) && $(PYTEST) tests/backend -q

test-agent:
	@cd $(SERVER_DIR) && $(PYTEST) tests/agent -q

test-worker:
	@cd $(SERVER_DIR) && $(PYTEST) tests/scheduler_worker -q

test-server:
	@cd $(SERVER_DIR) && $(PYTEST) tests/ -q

test-frontend:
	@cd $(MAIN_APP) && $(PNPM) test:run
	@cd $(CHILD_APP) && $(PNPM) test:run

test-e2e:
	@./tests/run-regression.sh

# ══════════════════════════════════════════════════════════
# 数据库迁移 (Alembic, backend 专属)
# ══════════════════════════════════════════════════════════
migrate:
	@cd $(ALEMBIC_DIR) && $(UV) run alembic upgrade head

migrate-current:
	@cd $(ALEMBIC_DIR) && $(UV) run alembic current

migrate-revision:
	@test -n "$(m)" || { echo "用法: make migrate-revision m=\"迁移描述\""; exit 1; }
	@cd $(ALEMBIC_DIR) && $(UV) run alembic revision --autogenerate -m "$(m)"

migrate-down:
	@cd $(ALEMBIC_DIR) && $(UV) run alembic downgrade -1

# ══════════════════════════════════════════════════════════
# Docker (默认 docker-compose.yml)
# ══════════════════════════════════════════════════════════
up:
	@$(COMPOSE) up -d --build

down:
	@$(COMPOSE) down

build-docker:
	@$(COMPOSE) build

pull:
	@$(COMPOSE) pull --ignore-pull-failures

ps:
	@$(COMPOSE) ps

restart:
	@$(COMPOSE) restart

logs:
	@$(COMPOSE) logs -f

logs-backend:
	@$(COMPOSE) logs -f backend

logs-agent:
	@$(COMPOSE) logs -f agent

logs-worker:
	@$(COMPOSE) logs -f scheduler_worker

logs-frontend:
	@$(COMPOSE) logs -f frontend-main frontend-child

shell:
	@$(COMPOSE) exec backend bash

# Production compose (docker-compose.production.yml)
# Pulls GHCR images — never builds locally. See SKILL: deploy-production.
up-prod:
	@$(COMPOSE) -f docker-compose.production.yml pull backend agent scheduler_worker frontend-main frontend-child
	@$(COMPOSE) -f docker-compose.production.yml up -d

down-prod:
	@$(COMPOSE) -f docker-compose.production.yml down

# ══════════════════════════════════════════════════════════
# 本地编译镜像 (CI 额度不足时替代方案)
# 流程: build-local → package-images → deploy-remote
# 或一键: deploy-local (= build + package + deploy-remote)
# 注意: 本地仅构建镜像，验证在生产服务器上完成 (health check)
# ══════════════════════════════════════════════════════════

# 本地编译全部 Docker 镜像并打上统一 tag
# Mac ARM 交叉编译到 Linux AMD64: make build-local DOCKER_PLATFORM=linux/amd64
# 本地 ARM 服务器: make build-local DOCKER_PLATFORM=linux/arm64
# 宿主机架构: make build-local DOCKER_PLATFORM=
build-local:
	@echo "═══════════════════════════════════════════════"
	@echo "  本地编译 Docker 镜像"
	@if [ -n "$(DOCKER_PLATFORM)" ]; then echo "  平台: $(DOCKER_PLATFORM)"; else echo "  平台: 宿主机 ($(shell uname -m))"; fi
	@echo "  标签: $(LOCAL_IMAGE_TAG)"
	@echo "═══════════════════════════════════════════════"
	@if [ -n "$(DOCKER_PLATFORM)" ]; then \
		DOCKER_BUILDKIT=1 DOCKER_DEFAULT_PLATFORM=$(DOCKER_PLATFORM) $(COMPOSE) -f docker-compose.production.yml build; \
	else \
		DOCKER_BUILDKIT=1 $(COMPOSE) -f docker-compose.production.yml build; \
	fi
	@echo ""
	@echo "重新标记为 $(LOCAL_IMAGE_PREFIX)/<service>:$(LOCAL_IMAGE_TAG) ..."
	@proj=$$(docker compose -f docker-compose.production.yml config --format json 2>/dev/null | python3 -c "import sys,json; print(json.load(sys.stdin).get('name',''))" 2>/dev/null); \
	if [ -z "$$proj" ]; then proj=$$(basename "$$(pwd)"); fi; \
	echo "  compose project: $$proj"; \
	for svc in backend:backend agent:agent scheduler_worker:scheduler-worker \
	            frontend-main:frontend-main frontend-child:frontend-child; do \
		compose_svc=$${svc%%:*}; \
		tag_svc=$${svc##*:}; \
		src="$${proj}-$${compose_svc}"; \
		dst="$(LOCAL_IMAGE_PREFIX)/$$tag_svc:$(LOCAL_IMAGE_TAG)"; \
		echo "  $$src → $$dst"; \
		docker tag "$$src" "$$dst" || { echo "✗ 标记失败: $$src (运行 docker images 确认镜像名)"; exit 1; }; \
	done
	@echo ""
	@echo "✓ 全部镜像编译完成"
	@docker images --format "table {{.Repository}}\t{{.Tag}}\t{{.Size}}\t{{.CreatedAt}}" \
		| grep "^$(LOCAL_IMAGE_PREFIX)/" || true

# 打包镜像为 tar.gz (用于 rsync/scp 传输到服务器)
package-images:
	@mkdir -p $(DIST_DIR)
	@echo "打包镜像 → $(DIST_DIR)/images.tar.gz ..."
	@docker save \
		"$(LOCAL_IMAGE_PREFIX)/backend:$(LOCAL_IMAGE_TAG)" \
		"$(LOCAL_IMAGE_PREFIX)/agent:$(LOCAL_IMAGE_TAG)" \
		"$(LOCAL_IMAGE_PREFIX)/scheduler-worker:$(LOCAL_IMAGE_TAG)" \
		"$(LOCAL_IMAGE_PREFIX)/frontend-main:$(LOCAL_IMAGE_TAG)" \
		"$(LOCAL_IMAGE_PREFIX)/frontend-child:$(LOCAL_IMAGE_TAG)" \
		| gzip > $(DIST_DIR)/images.tar.gz
	@ls -lh $(DIST_DIR)/images.tar.gz
	@echo "✓ 镜像包已就绪: $(DIST_DIR)/images.tar.gz"

# 传输镜像包 + 配置到远程服务器，加载并部署
# 注意: DEPLOY_REMOTE_DIR 必须使用绝对路径 (不能用 ~)
deploy-remote:
	@test -f .claude/skills/deploy-production/deploy.env || { echo "✗ .claude/skills/deploy-production/deploy.env 不存在 (见 SKILL.md prerequisites)"; exit 1; }
	@set -a && source .claude/skills/deploy-production/deploy.env && set +a && \
	echo "═══════════════════════════════════════════════" && \
	echo "  部署到远程服务器" && \
	echo "  目标: $${DEPLOY_SSH_USER}@$${DEPLOY_SSH_HOST}:$${DEPLOY_REMOTE_DIR}" && \
	echo "═══════════════════════════════════════════════" && \
	echo "" && \
	echo "══ 同步配置文件 ══" && \
	$(SYNC) \
		docker-compose.production.yml \
		docker-compose.production-pg.yml \
		nginx.production.conf \
		system-config.yaml \
		$${DEPLOY_SSH_USER}@$${DEPLOY_SSH_HOST}:$${DEPLOY_REMOTE_DIR}/ && \
	ssh -p $${DEPLOY_SSH_PORT:-22} $${DEPLOY_SSH_USER}@$${DEPLOY_SSH_HOST} \
		"mkdir -p $${DEPLOY_REMOTE_DIR}/scripts" && \
	$(SYNC) \
		scripts/init-prod-databases.sql \
		$${DEPLOY_SSH_USER}@$${DEPLOY_SSH_HOST}:$${DEPLOY_REMOTE_DIR}/scripts/ && \
	echo "" && \
	if [ -f "$(DIST_DIR)/images.tar.gz" ]; then \
		echo "══ 传输镜像包 ══" && \
		$(SYNC) \
			$(DIST_DIR)/images.tar.gz \
			$${DEPLOY_SSH_USER}@$${DEPLOY_SSH_HOST}:$${DEPLOY_REMOTE_DIR}/images.tar.gz && \
		echo "✓ 镜像包已传输"; \
	else \
		echo "ℹ 无镜像包 ($(DIST_DIR)/images.tar.gz 不存在)，跳过传输 (将使用服务器已有镜像)"; \
	fi && \
	echo "" && \
	echo "══ 远程加载并部署 ══" && \
	ssh -p $${DEPLOY_SSH_PORT:-22} $${DEPLOY_SSH_USER}@$${DEPLOY_SSH_HOST} "cd $${DEPLOY_REMOTE_DIR} && command -v docker >/dev/null 2>&1 || { echo 'docker not installed'; exit 1; }" && \
	ssh -p $${DEPLOY_SSH_PORT:-22} $${DEPLOY_SSH_USER}@$${DEPLOY_SSH_HOST} "cd $${DEPLOY_REMOTE_DIR} && if [ -f images.tar.gz ]; then echo 'Loading images...' && sudo docker load -i images.tar.gz && echo 'Images loaded' && rm -f images.tar.gz; else echo 'No image tarball, skipping load'; fi" && \
	ssh -p $${DEPLOY_SSH_PORT:-22} $${DEPLOY_SSH_USER}@$${DEPLOY_SSH_HOST} "cd $${DEPLOY_REMOTE_DIR} && echo 'Recreating services...' && sudo docker compose -f docker-compose.production.yml up -d" && \
	ssh -p $${DEPLOY_SSH_PORT:-22} $${DEPLOY_SSH_USER}@$${DEPLOY_SSH_HOST} "cd $${DEPLOY_REMOTE_DIR} && echo 'Waiting for backend...' && for i in $$(seq 1 30); do if sudo docker compose -f docker-compose.production.yml ps backend 2>/dev/null | grep -q healthy; then echo 'Backend healthy'; break; fi; if [ \$$i = 30 ]; then echo 'Backend timeout'; sudo docker compose -f docker-compose.production.yml logs --tail 30 backend; exit 1; fi; sleep 2; done" && \
	ssh -p $${DEPLOY_SSH_PORT:-22} $${DEPLOY_SSH_USER}@$${DEPLOY_SSH_HOST} "cd $${DEPLOY_REMOTE_DIR} && echo 'Reloading nginx...' && sudo docker exec numina-nginx nginx -s reload 2>/dev/null" && \
	ssh -p $${DEPLOY_SSH_PORT:-22} $${DEPLOY_SSH_USER}@$${DEPLOY_SSH_HOST} "cd $${DEPLOY_REMOTE_DIR} && sudo docker compose -f docker-compose.production.yml ps --format 'table {{.Name}}\t{{.Status}}'"
	@echo ""
	@echo "✓ 远程部署完成"

# 一键: 本地编译 + 打包 + 部署 (验证在生产服务器完成)
deploy-local: build-local
	@$(MAKE) package-images
	@$(MAKE) deploy-remote
	@echo ""
	@echo "═══════════════════════════════════════════════"
	@echo "  ✓ 本地编译部署完成"
	@echo "═══════════════════════════════════════════════"
	@echo ""
	@echo "镜像标签:"
	@echo "  $(LOCAL_IMAGE_PREFIX)/backend:$(LOCAL_IMAGE_TAG)"
	@echo "  $(LOCAL_IMAGE_PREFIX)/agent:$(LOCAL_IMAGE_TAG)"
	@echo "  $(LOCAL_IMAGE_PREFIX)/scheduler-worker:$(LOCAL_IMAGE_TAG)"
	@echo "  $(LOCAL_IMAGE_PREFIX)/frontend-main:$(LOCAL_IMAGE_TAG)"
	@echo "  $(LOCAL_IMAGE_PREFIX)/frontend-child:$(LOCAL_IMAGE_TAG)"
	@echo ""
	@echo "生产服务器 .env 中需设置:"
	@echo "  BACKEND_IMAGE=$(LOCAL_IMAGE_PREFIX)/backend:$(LOCAL_IMAGE_TAG)"
	@echo "  AGENT_IMAGE=$(LOCAL_IMAGE_PREFIX)/agent:$(LOCAL_IMAGE_TAG)"
	@echo "  SCHEDULER_WORKER_IMAGE=$(LOCAL_IMAGE_PREFIX)/scheduler-worker:$(LOCAL_IMAGE_TAG)"
	@echo "  FRONTEND_MAIN_IMAGE=$(LOCAL_IMAGE_PREFIX)/frontend-main:$(LOCAL_IMAGE_TAG)"
	@echo "  FRONTEND_CHILD_IMAGE=$(LOCAL_IMAGE_PREFIX)/frontend-child:$(LOCAL_IMAGE_TAG)"

# Dev compose (docker-compose.dev.yml) — SQLite, 无 Redis
up-dev:
	@$(COMPOSE) -f docker-compose.dev.yml up -d --build

down-dev:
	@$(COMPOSE) -f docker-compose.dev.yml down

# ══════════════════════════════════════════════════════════
# 部署
# ══════════════════════════════════════════════════════════
deploy: setup-data setup-env
	@echo "构建并启动 Docker 服务..."
	@$(COMPOSE) down --remove-orphans 2>/dev/null || true
	@$(COMPOSE) up -d --build
	@echo "等待服务启动..."
	@for i in $$(seq 1 30); do \
		if $(COMPOSE) ps backend 2>/dev/null | grep -q "healthy"; then break; fi; \
		sleep 2; \
	done
	@$(COMPOSE) ps backend 2>/dev/null | grep -q "healthy" || { echo "✗ Backend 启动超时"; exit 1; }
	@for i in $$(seq 1 30); do \
		if $(COMPOSE) ps agent 2>/dev/null | grep -q "healthy"; then break; fi; \
		sleep 2; \
	done
	@$(COMPOSE) ps agent 2>/dev/null | grep -q "healthy" || { echo "✗ Agent 启动超时"; exit 1; }
	@echo "验证 API 健康检查..."
	@curl -sf http://localhost/api/health >/dev/null || { echo "✗ API 健康检查失败"; exit 1; }
	@echo ""
	@echo "========================================"
	@echo "       Numina 部署完成"
	@echo "========================================"
	@echo ""
	@$(COMPOSE) ps
	@echo ""
	@echo "访问地址: http://localhost"
	@echo "数据目录: $(DATA_DIR)"
	@echo ""
	@echo "下一步: make setup-invitation-codes  (生成家庭邀请码)"
	@echo ""

deploy-images: setup-data setup-env
	@if ! grep -qE '^(BACKEND_IMAGE|FRONTEND_MAIN_IMAGE|FRONTEND_CHILD_IMAGE)=' .env 2>/dev/null; then \
		echo "未配置预构建镜像变量，使用默认 GHCR 地址..."; \
		echo "BACKEND_IMAGE=ghcr.io/vincentruan/numina/backend:latest" >> .env; \
		echo "AGENT_IMAGE=ghcr.io/vincentruan/numina/agent:latest" >> .env; \
		echo "SCHEDULER_WORKER_IMAGE=ghcr.io/vincentruan/numina/scheduler-worker:latest" >> .env; \
		echo "FRONTEND_MAIN_IMAGE=ghcr.io/vincentruan/numina/frontend-main:latest" >> .env; \
		echo "FRONTEND_CHILD_IMAGE=ghcr.io/vincentruan/numina/frontend-child:latest" >> .env; \
		echo "✓ 已写入 .env (如需自定义镜像地址，请编辑 .env 中的 *_IMAGE 变量)"; \
	fi
	@echo "拉取预构建镜像 (GHCR)..."
	@$(COMPOSE) -f docker-compose.production.yml pull backend agent scheduler_worker frontend-main frontend-child
	@echo "重启服务..."
	@$(COMPOSE) -f docker-compose.production.yml down --remove-orphans 2>/dev/null || true
	@$(COMPOSE) -f docker-compose.production.yml up -d --no-deps backend agent scheduler_worker frontend-main frontend-child nginx
	@echo "等待服务启动..."
	@for i in $$(seq 1 30); do \
		if $(COMPOSE) -f docker-compose.production.yml ps backend 2>/dev/null | grep -q "healthy"; then break; fi; \
		sleep 2; \
	done
	@$(COMPOSE) -f docker-compose.production.yml ps backend 2>/dev/null | grep -q "healthy" || { echo "✗ Backend 启动超时"; exit 1; }
	@echo "验证 API 健康检查..."
	@curl -sf http://localhost/api/health >/dev/null || { echo "✗ API 健康检查失败"; exit 1; }
	@echo ""
	@echo "========================================"
	@echo "   Numina 预构建镜像部署完成"
	@echo "========================================"
	@echo ""
	@$(COMPOSE) -f docker-compose.production.yml ps
	@echo ""
	@echo "访问地址: https://localhost (HTTPS) / http://localhost (HTTP)"
	@echo ""

deploy-dev: setup-data
	@echo "开发模式部署 (docker-compose.dev.yml, SQLite)..."
	@if [ ! -f .env ]; then \
		cp .env.examples/.env-dev .env; \
		echo "✓ 已从模板创建 .env (dev 模式)"; \
	fi
	@$(COMPOSE) -f docker-compose.dev.yml down --remove-orphans 2>/dev/null || true
	@$(COMPOSE) -f docker-compose.dev.yml up -d --build
	@echo "等待服务启动..."
	@for i in $$(seq 1 30); do \
		if $(COMPOSE) -f docker-compose.dev.yml ps backend 2>/dev/null | grep -q "healthy"; then break; fi; \
		sleep 2; \
	done
	@echo "初始化种子数据..."
	@cd $(SERVER_DIR) && TEST_DATABASE_URL="sqlite:///$$(pwd)/../$(DATA_DIR)/db/numina.db" $(UV) run python ../tests/data/seed_data.py --force || echo "⚠ 种子数据初始化失败"
	@$(COMPOSE) -f docker-compose.dev.yml restart backend
	@echo ""
	@echo "========================================"
	@echo "   Numina 开发模式部署完成"
	@echo "========================================"
	@echo ""
	@echo "测试账号:"
	@echo "  demouser / DemoPass123     — 完整演示数据"
	@echo "  test_rich / TestRich123!   — 完整回归数据"
	@echo "  test_empty / TestEmpty123! — 空家庭"
	@echo ""

# ══════════════════════════════════════════════════════════
# 维护
# ══════════════════════════════════════════════════════════
clean:
	@echo "清理构建产物与缓存..."
	@-rm -rf $(MAIN_APP)/dist $(CHILD_APP)/dist 2>/dev/null || true
	@-rm -rf $(SERVER_DIR)/.mypy_cache $(SERVER_DIR)/.ruff_cache .mypy_cache .ruff_cache 2>/dev/null || true
	@-find $(SERVER_DIR) -type d -name "__pycache__" -prune -exec rm -rf {} + 2>/dev/null || true
	@-find $(FRONTEND_DIR) -type d -name ".vite" -not -path "*/node_modules/*" -prune -exec rm -rf {} + 2>/dev/null || true
	@echo "✓ 清理完成 (未触碰 node_modules / .numina/data / 测试产物)"
