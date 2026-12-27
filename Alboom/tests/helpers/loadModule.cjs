const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..', '..');

function loadModule(relativePath) {
  const filename = path.join(root, relativePath);
  const exportedNames = [];
  let code = fs.readFileSync(filename, 'utf8');

  code = code.replace(/^import\s+[^;]+;\s*$/gm, '');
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
  };

  vm.runInNewContext(code, sandbox, { filename });
  return sandbox.module.exports;
}

module.exports = { loadModule, root };
