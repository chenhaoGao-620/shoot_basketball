/* Package only the approved runtime and model for direct file:// use.
   Inputs in vendor/ are the extracted npm package/ and pose_landmarker_full.task. */
const fs = require('node:fs'), zlib = require('node:zlib'), crypto = require('node:crypto');
process.chdir(require('node:path').join(__dirname,'../vendor'));
const inputs={loader:'package/wasm/vision_wasm_internal.js',wasm:'package/wasm/vision_wasm_internal.wasm',model:'pose_landmarker_full.task'};
const data={};
for(const [key,file] of Object.entries(inputs)){
 const bytes=fs.readFileSync(file);
 if(key==='model' && crypto.createHash('sha256').update(bytes).digest('hex')!=='5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1')throw Error('Model mismatch');
 data[key]=zlib.gzipSync(bytes,{level:9}).toString('base64');
 if(!zlib.gunzipSync(Buffer.from(data[key],'base64')).equals(bytes))throw Error('Packing failed');
}
for (const name of ['LICENSE','NOTICE','vision_bundle.js'])fs.copyFileSync('package/'+name,name);
fs.writeFileSync('data.js','window.localPoseData='+JSON.stringify(data)+';\n');
console.log(fs.statSync('data.js').size);
