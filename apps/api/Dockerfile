FROM node:24-slim
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY packages/contracts/package.json packages/contracts/
RUN pnpm install --frozen-lockfile --filter @kh/api...
COPY packages/contracts packages/contracts
COPY apps/api apps/api
WORKDIR /repo/apps/api
RUN pnpm exec prisma generate && pnpm build
EXPOSE 4000
# Apply migrations, optionally seed demo users, then start. Fine for a single-instance POC.
CMD ["sh", "-c", "pnpm exec prisma migrate deploy && if [ \"$SEED_DEMO_USERS\" = true ]; then node dist/seed.js; fi && node dist/main.js"]
