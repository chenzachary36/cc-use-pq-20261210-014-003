import { mkdir,readFile,writeFile,copyFile } from 'node:fs/promises';
import { relative,resolve,join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { brotliCompressSync } from 'node:zlib';
import { rollup } from 'rollup';

export function initialGraph(chunks,entry) {
  const files=new Map(chunks.map(row => [row.url,row]));
  const visited=new Set();
  function visit(url) {
    if (visited.has(url)) return;
    visited.add(url);
    const row=files.get(url);
    if (!row) throw new Error('构建图缺少文件 '+url);
    row.imports.forEach(visit);
  }
  visit(entry);
  return [...visited].map(url => files.get(url));
}
function manifest(files,mode) {
  const scripts=files.filter(row => row.type === 'chunk').map(row => ({
    url:'/'+row.fileName,entry:row.isEntry,
    imports:row.imports.map(name => '/'+name),
    dynamic:row.dynamicImports.map(name => '/'+name),
    sources:Object.entries(row.modules).filter(([,info]) => info.renderedLength)
      .map(([path]) => relative(process.cwd(),path)).sort(),
    bytes:Buffer.byteLength(row.code),brotli:brotliCompressSync(row.code).length,
  }));
  const entry=scripts.find(row => row.entry).url;
  const first=initialGraph(scripts,entry);
  return {
    mode,entry,scripts,initial:{ requests:first.length,bytes:first.reduce((sum,row) => sum+row.bytes,0),
      brotli:first.reduce((sum,row) => sum+row.brotli,0) },
  };
}
async function render(graph,root,mode,template) {
  const directory=join(root,mode);
  await mkdir(directory,{ recursive:true });
  const { output }=await graph.write({
    dir:directory,format:'es',entryFileNames:'js/trail-[hash].js',chunkFileNames:'js/[name]-[hash].js',
    inlineDynamicImports:mode === 'single',
  });
  const result=manifest(output,mode);
  await Promise.all([
    writeFile(join(directory,'index.html'),template.replace('__ENTRY__',result.entry)),
    copyFile('web/style.css',join(directory,'style.css')),
    writeFile(join(directory,'manifest.json'),JSON.stringify(result,null,2)+'\n'),
  ]);
  return result;
}
export async function compile(root='dist') {
  const template=await readFile('web/index.html','utf8');
  const graph=await rollup({ input:'web/entry.js' });
  try {
    const split=await render(graph,root,'split',template);
    const single=await render(graph,root,'single',template);
    return { split,single };
  } finally { await graph.close(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const data=await compile();
  for (const row of Object.values(data)) console.log(JSON.stringify({ mode:row.mode,initial:row.initial }));
}
