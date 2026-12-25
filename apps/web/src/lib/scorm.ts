import 'server-only';
import { strToU8, zipSync } from 'fflate';

/**
 * Packages for learning systems (LMS): the downloaded demo, a list of what is in it, and
 * a script that tells the system how far somebody got.
 */
export type ScormVersion = '1.2' | '2004';

const escapeXml = (s: string) =>
  s
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * Runs in the demo's page. It finds the system's own object in one of the pages around it,
 * keeps the place where the learner stopped, and reports the demo as completed when its end
 * is reached. Without such an object the demo simply plays.
 */
export const scormScript = `(function () {
  function find(name) {
    var at = window;
    for (var i = 0; i < 12; i++) {
      try {
        if (at[name]) return at[name];
        if (at.parent && at.parent !== at) at = at.parent;
        else if (at.opener) at = at.opener;
        else return null;
      } catch (e) {
        return null;
      }
    }
    return null;
  }
  var api = find('API_1484_11');
  var modern = !!api;
  if (!api) api = find('API');
  if (!api) return;
  var began = Date.now();
  var over = false;
  function call(name, a, b) {
    try {
      return api[(modern ? '' : 'LMS') + name](a, b);
    } catch (e) {
      return '';
    }
  }
  var status = modern ? 'cmi.completion_status' : 'cmi.core.lesson_status';
  var place = modern ? 'cmi.location' : 'cmi.core.lesson_location';
  call('Initialize', '');
  var before = String(call('GetValue', status));
  var done = before === 'completed' || before === 'passed';
  if (!done) call('SetValue', status, 'incomplete');
  call('Commit', '');
  document.addEventListener('demo:event', function (e) {
    var player = window.DemoPlayer && window.DemoPlayer.current;
    if (e.detail.type === 'step_seen' && player) call('SetValue', place, String(player.index));
    else if (e.detail.type === 'finished') {
      call('SetValue', place, '');
      if (!done) call('SetValue', status, 'completed');
      done = true;
    } else return;
    call('Commit', '');
  });
  document.addEventListener('DOMContentLoaded', function () {
    var player = window.DemoPlayer && window.DemoPlayer.current;
    var index = parseInt(call('GetValue', place), 10);
    if (player && index > 0) player.go(index);
  });
  function time(ms) {
    var all = Math.round(ms / 1000);
    var h = Math.floor(all / 3600);
    var m = Math.floor((all % 3600) / 60);
    var s = all % 60;
    if (modern) return 'PT' + h + 'H' + m + 'M' + s + 'S';
    function two(n) {
      return (n < 10 ? '0' : '') + n;
    }
    return ('000' + h).slice(-4) + ':' + two(m) + ':' + two(s);
  }
  window.addEventListener('pagehide', function () {
    if (over) return;
    over = true;
    call('SetValue', modern ? 'cmi.session_time' : 'cmi.core.session_time', time(Date.now() - began));
    call('SetValue', modern ? 'cmi.exit' : 'cmi.core.exit', done ? (modern ? 'normal' : '') : 'suspend');
    call('Commit', '');
    call(modern ? 'Terminate' : 'Finish', '');
  });
})();`;

export function manifest(version: ScormVersion, id: string, title: string): string {
  const [namespaces, schema, type] =
    version === '1.2'
      ? [
          'xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"',
          '1.2',
          'adlcp:scormtype',
        ]
      : [
          'xmlns="http://www.imsglobal.org/xsd/imscp_v1p1" xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_v1p3"',
          '2004 4th Edition',
          'adlcp:scormType',
        ];
  const name = escapeXml(title);
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="demo-${id}" version="1.0" ${namespaces}>
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>${schema}</schemaversion>
  </metadata>
  <organizations default="org">
    <organization identifier="org">
      <title>${name}</title>
      <item identifier="item" identifierref="demo">
        <title>${name}</title>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="demo" type="webcontent" ${type}="sco" href="index.html">
      <file href="index.html"/>
    </resource>
  </resources>
</manifest>
`;
}

export function scormPackage(
  version: ScormVersion,
  demo: { id: string; title: string; html: string },
): Uint8Array<ArrayBuffer> {
  return zipSync({
    'imsmanifest.xml': strToU8(manifest(version, demo.id, demo.title)),
    'index.html': strToU8(demo.html),
  });
}
