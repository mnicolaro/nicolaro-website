'use strict';
const {onCall,HttpsError}=require('firebase-functions/v2/https');
const {ImageAnnotatorClient}=require('@google-cloud/vision');
const owner='R9zt3o3G1GRDRuKlFX2vMY933F92';
const vision=new ImageAnnotatorClient();
exports.recognizeTaskInk=onCall({region:'us-east1',cors:['https://www.nicolaro.com','https://nicolaro.com'],timeoutSeconds:45,memory:'256MiB',maxInstances:1,concurrency:1,minInstances:0},async request=>{
  if(request.auth?.uid!==owner)throw new HttpsError('permission-denied','Only the project owner can recognize handwriting.');
  const image=request.data?.image;
  if(typeof image!=='string'||image.length<32||image.length>1400000||!(/^[A-Za-z0-9+/]+={0,2}$/).test(image))throw new HttpsError('invalid-argument','Invalid handwriting image.');
  const bytes=Buffer.from(image,'base64');
  if(bytes.length<24||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.readUInt32BE(16)>2400||bytes.readUInt32BE(20)>1200)throw new HttpsError('invalid-argument','Expected a small PNG image.');
  try{
    const [result]=await vision.documentTextDetection({image:{content:bytes},imageContext:{languageHints:['en']}});
    if(result.error?.message)throw Error('Vision returned an error');
    const text=(result.fullTextAnnotation?.text||'').trim().slice(0,12000);
    if(!text)throw new HttpsError('failed-precondition','No handwriting could be read. Try writing more clearly.');
    return {text};
  }catch(e){
    if(e instanceof HttpsError)throw e;
    throw new HttpsError('unavailable','Handwriting service is unavailable. Your original handwriting is unchanged.');
  }
});
