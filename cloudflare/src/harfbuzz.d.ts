declare module '*.wasm' {
  const module: WebAssembly.Module;
  export default module;
}
declare module 'harfbuzzjs/hbjs.js' {
  const hbjs: (instance: WebAssembly.Instance) => any;
  export default hbjs;
}
