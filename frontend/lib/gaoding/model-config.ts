import catalog from './catalog.json' with {type:'json'};
export type ModelConfig={ratios:string[];resolutions:string[];defaultResolution:string;minDuration:number;maxDuration:number;durationOptions:number[];defaultDuration:number;hasReference:boolean;hasStyle:boolean;hasAudio:boolean;imageRefs:boolean;videoRefs:boolean;audioRefs:boolean};
const settings:Record<string,ModelConfig>=catalog.modelSettings;
const fallback:ModelConfig={ratios:['智能比例'],resolutions:[],defaultResolution:'',minDuration:1,maxDuration:30,durationOptions:[],defaultDuration:5,hasReference:false,hasStyle:false,hasAudio:false,imageRefs:false,videoRefs:false,audioRefs:false};
export function modelConfig(mode:string,model:string):ModelConfig{return settings[mode+':'+model]||fallback;}
export const allRatios=[...new Set(Object.values(settings).flatMap(x=>x.ratios))];
export const allResolutions=['',...new Set(Object.values(settings).flatMap(x=>x.resolutions))];
export function normalizeDuration(config:ModelConfig,n:number){if(config.durationOptions.length)return config.durationOptions.reduce((a,b)=>Math.abs(b-n)<Math.abs(a-n)?b:a);return Math.min(config.maxDuration,Math.max(config.minDuration,n));}
export function maxAttachments(mode:string,model:string,reference:string){const c=modelConfig(mode,model);return mode==='video'&&((c.hasReference&&reference==='首尾帧')||!c.imageRefs)?2:10;}
export function acceptsAsset(mode:string,model:string,reference:string,mime:string){if(mode==='agent')return true;if(mime.startsWith('image/'))return true;if(mode==='image')return false;const c=modelConfig(mode,model);if(c.hasReference&&reference==='首尾帧')return false;return(c.videoRefs&&mime.startsWith('video/'))||(c.audioRefs&&mime.startsWith('audio/'));}
