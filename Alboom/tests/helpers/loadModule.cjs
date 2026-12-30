const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..', '..');

// Los imports relativos se cargan de verdad; los demás (React Native, Expo, Supabase) quedan
// vacíos salvo que se entregue un reemplazo en mocks, por la ruta tal como se importa.
function loadModule(relativePath, mocks = {}) {
  const filename = path.join(root, relativePath);
  const exportedNames = [];
  let code = fs.readFileSync(filename, 'utf8');

  code = code.replace(/^import\s+(?:\*\s+as\s+(\w+)|(\w+)|(\{[^}]*\}))\s+from\s+'([^']+)';/gm, (_, all, def, names, from) => {
    const source = `__import('${from}')`;
    if (all) return `const ${all} = ${source};`;
    if (def) return `const ${def} = ${source}.default;`;
    return `const ${names.replace(/\s+as\s+/g, ': ')} = ${source};`;
  });
  code = code.replace(/^import\s+[^;]+;\s*$/gm, '');
  const load = (from) => {
    if (mocks[from]) return mocks[from];
    if (!from.startsWith('.')) return {};
    const file = path.join(path.dirname(filename), from + '.js');
    return fs.existsSync(file) ? loadModule(path.relative(root, file), mocks) : {};
  };
  code = code.replace(/export\s+const\s+([A-Za-z_$][\w$]*)/g, (_, name) => {
    exportedNames.push(name);
    return `const ${name}`;
  });
  code = code.replace(/export\s+function\s+([A-Za-z_$][\w$]*)/g, (_, name) => {
    exportedNames.push(name);
    return `function ${name}`;
  });

  code += `\nmodule.exports = { ${[...new Set(exportedNames)].join(', ')} };`;

  const sandbox = {
    module: { exports: {} },
    exports: {},
    console,
    Date,
    Math,
    Number,
    String,
    Array,
    Object,
    RegExp,
    JSON,
    __import: load,
    fetch: mocks.fetch,
    setTimeout,
    clearTimeout,
  };

  vm.runInNewContext(code, sandbox, { filename });
  return sandbox.module.exports;
}

module.exports = { loadModule, root };
