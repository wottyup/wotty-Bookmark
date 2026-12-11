import { expect, it, vi } from 'vitest';
import { authorizeAdminFavicons } from './admin-favicon-authorization';

const connection = { serverUrl: 'https://bookmarks.test', token: 'paired-session', loginIdentifier: 'owner', connectedAt: '' };
const sender = { url: 'https://bookmarks.test/categories', frameId: 0 };
const payload = { token: 'admin-session', urls: ['http://10.0.0.1:8080'] };
function reader() {
  return vi.fn(async (path: string, _token: string): Promise<unknown> => path === '/api/v1/me' ? { id: 'same-account' } : { bookmarks: [{ url: 'http://10.0.0.1:8080/dashboard' }] });
}

it('authorizes only the paired origin and account and retains the saved page and port', async () => {
  const read = reader();
  await expect(authorizeAdminFavicons(connection, sender, payload, read)).resolves.toEqual({ connection, urls: ['http://10.0.0.1:8080/dashboard'] });
  expect(read).toHaveBeenCalledWith('/api/v1/me', 'paired-session');
  expect(read).toHaveBeenCalledWith('/api/v1/me', 'admin-session');
  expect(read).toHaveBeenCalledWith('/api/v1/library', 'paired-session');
});

it.each([
  { ...sender, url: 'https://evil.test' },
  { ...sender, url: 'https://bookmarks.test:8443/categories' },
  { ...sender, frameId: 1 },
  { ...sender, url: undefined },
])('refuses a different origin or subframe before reading credentials or bookmarks', async source => {
  const read = reader();
  await expect(authorizeAdminFavicons(connection, source, payload, read)).rejects.toMatchObject({ code: 'wrong-server' });
  expect(read).not.toHaveBeenCalled();
});

it('refuses a missing connection or different account without reading the library', async () => {
  const read = reader();
  await expect(authorizeAdminFavicons(null, sender, payload, read)).rejects.toMatchObject({ code: 'not-connected' });
  read.mockImplementation(async (_path, token) => ({ id: token }));
  await expect(authorizeAdminFavicons(connection, sender, payload, read)).rejects.toMatchObject({ code: 'wrong-account' });
  expect(read.mock.calls.every(([path]) => path === '/api/v1/me')).toBe(true);
});

it('refuses arbitrary LAN sites, different ports and non-local or oversized requests', async () => {
  for (const url of ['http://10.0.0.2:8080', 'http://10.0.0.1:9090']) {
    await expect(authorizeAdminFavicons(connection, sender, { ...payload, urls: [url] }, reader())).rejects.toMatchObject({ code: 'not-bookmarked' });
  }
  for (const urls of [['https://public.test'], ['file:///secret'], Array(9).fill('http://10.0.0.1:8080')]) {
    const read = reader();
    await expect(authorizeAdminFavicons(connection, sender, { ...payload, urls }, read)).rejects.toMatchObject({ code: 'invalid-request' });
    expect(read).not.toHaveBeenCalled();
  }
});
