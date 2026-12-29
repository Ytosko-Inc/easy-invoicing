// Builds with your deploy.json and puts the app online. Extra words go to `cf deploy`, for example: npm run deploy -- --secrets-file .env.secrets
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';

if (!existsSync('deploy.json')) throw new Error('Copy deploy.example.json to deploy.json and fill it in first');
execSync(['npx vite build && npx cf deploy --prebuilt', ...process.argv.slice(2)].join(' '), { stdio: 'inherit', env: { ...process.env, DEPLOY: '1' } });
