'use strict';
// Static build only. Never install or evaluate the original compilers in the web server.
const fs = require('node:fs');
const path = require('node:path');
const jade = require('jade');
const coffee = require('coffee-script');
const less = require('less');
const terser = require('terser');
const client = path.resolve(__dirname, '../../client');
const output = path.resolve(__dirname, '../public');
const read = (name) =>
  fs.readFileSync(path.resolve(client, name), 'utf8').replace(/\r\n/g, '\n');
const write = (name, data) => fs.writeFileSync(path.join(output, name), data);
const compile = (source) => coffee.compile(source, { bare: true });
// Select the original browser bindings without the Socket.IO and account plumbing.
function section(source, start, end) {
  const a = source.indexOf(start),
    b = end ? source.indexOf(end, a + start.length) : source.length;
  if (a < 0 || b <= a) throw new Error('Source section missing: ' + start);
  return source.slice(a, b);
}
async function build() {
  fs.mkdirSync(output, { recursive: true });
  const markup = jade.compile(read('jade/app.jade'), {
    compileDebug: false,
    pretty: true,
  })({
    static: '/',
    offline: false,
    development: false,
    auth: false,
    cache_breaker: false,
    webrtc: false,
  });
  write('index.html', markup.trim().replace(/[ \t]+$/gm, '') + '\n');
  const stylesheet = await new Promise((resolve, reject) => {
    new less.Parser({ paths: [path.join(client, 'less')] }).parse(
      read('less/protobowl.less'),
      (err, tree) => {
        if (err) reject(err);
        else resolve(tree.toCSS({ compress: true }));
      },
    );
  });
  write('protobowl.css', stylesheet.trimEnd() + '\n');
  const icons = read('../rocks/build/vendor/font-awesome.css')
    .replace(
      /  src: [^\n]+;\n  src: [^\n]+;/,
      "  src: url('/fontawesome-webfont.woff') format('woff');",
    )
    .replace(/[ \t]+$/gm, '');
  write('icons.css', icons.trim() + '\n');
  const bindings = read('bindings.coffee'),
    plugins = read('plugins.coffee'),
    annotations = read('annotations.coffee');
  const source = [
    compile(read('lib/time.coffee')),
    compile(
      section(plugins, 'jQuery.fn.disable =', '# inspired by') +
        section(plugins, 'jQuery.fn.capQueue =', 'jQuery.fn.firework =') +
        section(plugins, '# an expando is', 'do ->\n\t# new years'),
    ),
    compile(
      section(annotations, 'PUBLIC_ROOMS =', 'createAlert =') +
        section(annotations, 'userSpan =', 'render_admin_panel ='),
    ),
    compile(read('render.coffee')),
    compile(
      section(
        bindings,
        "jQuery('.bundle .breadcrumb')",
        "$('.new-room').mouseover",
      ) +
        section(bindings, "actionMode = ''", '$(window).resize ->') +
        section(bindings, 'mobileLayout = ->', "$('.show_image')") +
        section(bindings, "$('.navbar').click"),
    ),
    read('../rocks/live.js'),
  ].join('\n;\n');
  const result = await terser.minify(
    '(function($){\n' + source + '\n})(jQuery);',
    { compress: { passes: 2 }, mangle: true },
  );
  const originals = ['jquery.min.js', 'modernizr.js', 'bootstrap.js'].map((f) =>
    read('lib/' + f)
      .trim()
      .replace(/[ \t]+$/gm, ''),
  );
  write(
    'app.js',
    originals
      .concat([
        '/* Rockbowl · compiled from client/ and rocks/live.js */',
        result.code,
      ])
      .join('\n;\n') + '\n',
  );
  for (const f of [
    'favicon.ico',
    'img/touch-icon.png',
    'img/icon-transparent.png',
    'sound/ding.wav',
  ]) {
    write(path.basename(f), fs.readFileSync(path.join(client, 'static', f)));
  }
  write(
    'fontawesome-webfont.woff',
    fs.readFileSync(path.join(__dirname, 'vendor/fontawesome-webfont.woff')),
  );
}
build().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
