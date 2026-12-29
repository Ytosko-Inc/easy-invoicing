import { routes } from '../http';
import { loadSettings } from '../load';

const r = routes();
r.get('/api/settings', async (c) => c.json(await loadSettings(c.var.db)));
export default r;
