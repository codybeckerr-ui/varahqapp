// Inference stays inside the browser. No customer image is sent to the model host.
let loaded;
async function load() {
  const url='https://cdn.jsdelivr.net/npm/face-api.js@0.22.2/dist/face-api.min.js';
  const response=await fetch(url,{integrity:'sha384-gzn2n++arkvyhdNLmUf1s6F5NZ8iAbZ7FhIt+Zw7Jlf1n/vNTmZ3+cYr7S4ogyco'});
  const local=URL.createObjectURL(new Blob([await response.arrayBuffer()],{type:"text/javascript"}));
  try { importScripts(local); } finally { URL.revokeObjectURL(local); }
  faceapi.env.setEnv({fetch:self.fetch.bind(self),Canvas:OffscreenCanvas,Image:ImageBitmap,Video:class {},ImageData,CanvasRenderingContext2D:class {}});
  await faceapi.tf.setBackend('cpu');
  await faceapi.nets.tinyFaceDetector.loadFromUri('https://cdn.jsdelivr.net/gh/justadudewhohacks/face-api.js@0.22.2/weights');
}
onmessage=async ({data:{pixels,width,height}})=>{
  try {
    await (loaded ||= load());
    const input=faceapi.tf.tidy(()=>faceapi.tf.tensor3d(pixels,[height,width,4],'int32').slice([0,0,0],[height,width,3]));
    try {
      const results=await faceapi.detectAllFaces(input,new faceapi.TinyFaceDetectorOptions({inputSize:224,scoreThreshold:.55}));
      postMessage(results.map(({box})=>({originX:box.x,originY:box.y,width:box.width,height:box.height})));
    } finally {input.dispose();}
  } catch(error) {postMessage({error:error.message});}
};
