// Lets Node load `.wasm` imports the way Wrangler's CompiledWasm rule does.
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';

registerHooks({
  load(url, context, nextLoad) {
    if (!url.endsWith('.wasm')) return nextLoad(url, context);
    const b64 = readFileSync(new URL(url)).toString('base64');
    return {
      format: 'module',
      shortCircuit: true,
      source: `export default new WebAssembly.Module(Buffer.from('${b64}', 'base64'));`,
    };
  },
});
