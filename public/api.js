// Talks to this app's own server (server.py) for Claude calls.
// Gives the page the same small interface the claude.ai version uses: claude.use('sample').
{
  if (!window.claude) {
    const post = async (url, body) => {
      let r;
      try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
      catch { throw { code: 'api_error', message: 'No connection to the server' }; }
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw { code: data.error || 'api_error', message: data.message || `Server error ${r.status}` };
      return data;
    };
    const toBase64 = blob => new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(String(f.result).split(',')[1]); f.onerror = rej; f.readAsDataURL(blob); });
    const sample = async (input, opts = {}) => {
      const messages = typeof input === 'string' ? [{ role: 'user', content: input }] : input;
      const { text } = await post('/api/chat', { messages });
      opts.onText?.({ text, delta: text });
      return { text, truncated: false };
    };
    // The scan prompt lives on the server; the page only sends the photo.
    sample.json = async (_prompt, opts = {}) => post('/api/scan', { image: await toBase64(opts.images[0]), tier: opts.modelTier, live: !!opts.live });
    window.claude = { use: async name => (name === 'sample' ? sample : null) };
  }
}
