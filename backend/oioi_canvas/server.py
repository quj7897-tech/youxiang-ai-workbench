# coding: utf-8
"""Independent local creative workspace. Real providers only, opt-in billed tasks."""
import base64,hashlib,io,ipaddress,json,math,mimetypes,os,re,secrets,shutil,socket,sqlite3,subprocess,tempfile,time,uuid,zipfile
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from urllib.parse import urlparse
from typing import Literal
import httpx
from dotenv import dotenv_values
from fastapi import FastAPI,Request,UploadFile,File,HTTPException
from fastapi.responses import JSONResponse,FileResponse,Response
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException
from PIL import Image,ImageOps,ImageDraw,UnidentifiedImageError
from pydantic import BaseModel,Field,ConfigDict
ROOT=Path(__file__).resolve().parent
DATA=Path(os.getenv('OIIOII_DATA',str(ROOT/'data'))).resolve()
DB=DATA/'workspace.sqlite3'
SEED='f150f44e-bb4c-4077-b3aa-ff964fadd9b9'
POOL=ThreadPoolExecutor(max_workers=2,thread_name_prefix='oii')
Image.MAX_IMAGE_PIXELS=40_000_000

def uid():return uuid.uuid4().hex

def fail(code,message,status=400):raise HTTPException(status,{'code':code,'message':message})

def db():
 c=sqlite3.connect(DB,timeout=20);c.row_factory=sqlite3.Row;c.execute('PRAGMA foreign_keys=ON');return c

def init():
 DATA.mkdir(parents=True,exist_ok=True);(DATA/'media').mkdir(exist_ok=True)
 with db() as c:
  c.execute('PRAGMA journal_mode=WAL')
  c.executescript('''CREATE TABLE IF NOT EXISTS projects(id TEXT,owner TEXT,payload TEXT NOT NULL,version INTEGER NOT NULL,PRIMARY KEY(id,owner));
CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY,owner TEXT,payload TEXT NOT NULL,file TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS quotes(id TEXT PRIMARY KEY,owner TEXT,payload TEXT NOT NULL,cost REAL,expires REAL,job TEXT);
CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,owner TEXT,payload TEXT NOT NULL,request_key TEXT,UNIQUE(owner,request_key));
CREATE TABLE IF NOT EXISTS shares(token TEXT PRIMARY KEY,owner TEXT,project TEXT,expires REAL);''')
  for row in c.execute('SELECT * FROM jobs').fetchall():
   j=json.loads(row['payload'])
   if j['status']in('queued','running'):
    j['status']='submission_unknown' if j.get('kind')not in('trim','extract-audio','replace-audio') else 'interrupted'
    j['error']={'code':'INTERRUPTED','message':'服务重启。未自动重复提交；请先核对结果再重试。'}
    c.execute('UPDATE jobs SET payload=? WHERE id=?',(json.dumps(j,ensure_ascii=False),j['id']))

@asynccontextmanager
async def lifespan(app):
 init();yield

app=FastAPI(title='OiiOii Local Workspace',lifespan=lifespan)
@app.middleware('http')
async def boundary(request,call_next):
 if request.url.hostname not in('localhost','127.0.0.1','::1','testserver'):return JSONResponse({'error':{'code':'LOCAL_ONLY','message':'仅允许本机访问。'}},status_code=403)
 origin=request.headers.get('origin')
 if request.method not in('GET','HEAD','OPTIONS')and origin and urlparse(origin).netloc!=request.url.netloc:return JSONResponse({'error':{'code':'ORIGIN_REJECTED','message':'请从本工作台操作。'}},status_code=403)
 try:
  limit=125*1024*1024 if request.url.path in('/api/assets','/api/projects/import') else 4*1024*1024
  if int(request.headers.get('content-length',0))>limit:return JSONResponse({'error':{'code':'TOO_LARGE','message':'请求文件过大。'}},status_code=413)
 except ValueError:return JSONResponse({'error':{'code':'BAD_REQUEST','message':'请求格式错误。'}},status_code=400)
 # 已并入工作台：单用户本地，统一归并为 default（与工作台 owner_id 一致，实现数据互通）
 request.state.owner='default'
 response=await call_next(request)
 response.headers['X-Content-Type-Options']='nosniff';response.headers['Referrer-Policy']='same-origin'
 return response
@app.exception_handler(StarletteHTTPException)
async def http_error(request,exc):return JSONResponse({'error':exc.detail if isinstance(exc.detail,dict)else {'code':'HTTP_ERROR','message':str(exc.detail)}},status_code=exc.status_code)
@app.exception_handler(RequestValidationError)
async def validation_error(request,exc):return JSONResponse({'error':{'code':'VALIDATION_ERROR','message':'请检查字段格式、长度与数量。'}},status_code=422)
@app.exception_handler(Exception)
async def unexpected(request,exc):return JSONResponse({'error':{'code':'INTERNAL_ERROR','message':'操作未完成，请稍后重试。'}},status_code=500)

def owner(request):return request.state.owner

def config():
 previous={} if os.getenv('OIIOII_TEST')=='1' else dotenv_values(ROOT.parents[0]/'.env')
 current=dotenv_values(ROOT/'.env')
 def get(k,default=''):
  if k in os.environ:return os.environ[k]or default
  return current.get(k)or previous.get(k)or default
 out={}
 for kind,prefix,cost,maxcost in [('image','IMAGE','IMAGE_UNIT_COST',.5),('chat','LLM','LLM_REQUEST_COST',.5),('reverse','LLM','LLM_REQUEST_COST',.5),('video','VIDEO','VIDEO_SECOND_COST',2),('tts','TTS','TTS_REQUEST_COST',.5),('layers','IMAGE','LAYERS_REQUEST_COST',.5)]:
  try:price=float(get(cost,'0'))
  except ValueError:price=0
  model=get(prefix+'_MODEL_NAME',get(prefix+'_MODEL'))
  base=get(prefix+'_API_BASE_URL',get(prefix+'_BASE_URL','https://ark.cn-beijing.volces.com/api/v3')).rstrip('/')
  key=get(prefix+'_API_KEY');valid=bool(key and model and math.isfinite(price)and price>0 and base.startswith('https://'))
  out[kind]={'key':key,'base':base,'model':model,'unitCost':price if math.isfinite(price)else 0,'maxCost':maxcost,'configured':valid}
 return out
def provider_signature(cfg):return hashlib.sha256((cfg['model']+'|'+cfg['base']+'|'+hashlib.sha256(cfg['key'].encode()).hexdigest()).encode()).hexdigest()

@app.get('/health')
def health():return {'status':'ok'}
@app.get('/api/status')
def status():return {'capabilities':{k:{x:v[x]for x in('configured','model','unitCost','maxCost')}for k,v in config().items()},'ffmpeg':bool(shutil.which('ffmpeg')),'localOnly':True}

def asset(c,ident,user):
 if not isinstance(ident,str)or not re.fullmatch(r'[A-Za-z0-9_-]{1,100}',ident):fail('INVALID_ASSET_ID','素材标识无效。')
 row=c.execute('SELECT * FROM assets WHERE id=? AND owner=?',(ident,user)).fetchone()
 if not row:fail('ASSET_NOT_FOUND','没有找到可访问的素材。',404)
 return json.loads(row['payload']),DATA/'media'/row['file']

def project(c,ident,user):
 row=c.execute('SELECT payload FROM projects WHERE id=? AND owner=?',(ident,user)).fetchone()
 if not row:fail('PROJECT_NOT_FOUND','项目不存在或无权访问。',404)
 return json.loads(row['payload'])

def store_asset(user,name,raw,kind=None):
 if len(raw)>100*1024*1024:fail('TOO_LARGE','素材最大100MB。',413)
 ident=uid();width=height=duration=None;ext=''
 try:
  im=Image.open(io.BytesIO(raw));im.verify();im=ImageOps.exif_transpose(Image.open(io.BytesIO(raw)));width,height=im.size
  if width*height>40_000_000 or len(raw)>20*1024*1024:fail('TOO_LARGE','图片最大20MB或4000万像素。',413)
  output=io.BytesIO();im.save(output,format='PNG');raw=output.getvalue();ext='.png';kind='image'
 except (UnidentifiedImageError,OSError,ValueError):
  if kind=='image':fail('INVALID_FILE','文件内容不是受支持的真实图片。')
  media_magic=raw[4:8]==b'ftyp' or raw[:4]in(b'\x1aE\xdf\xa3',b'RIFF',b'fLaC',b'OggS')or raw[:3]==b'ID3'or(len(raw)>1 and raw[0]==255 and raw[1]&224==224)
  if not media_magic:fail('INVALID_FILE','文件头不是受支持的二进制媒体；不接受播放列表或外部引用文档。')
  if not shutil.which('ffprobe'):fail('MEDIA_UNAVAILABLE','缺少ffprobe，不能验证音视频。')
  with tempfile.TemporaryDirectory(dir=DATA)as tmp:
   path=Path(tmp)/'upload';path.write_bytes(raw)
   try:
    proc=subprocess.run(['ffprobe','-v','error','-protocol_whitelist','file,pipe','-show_format','-show_streams','-of','json',str(path)],capture_output=True,timeout=20,check=True)
    info=json.loads(proc.stdout);streams=info.get('streams',[]);fmt=info.get('format',{}).get('format_name','');duration=float(info['format'].get('duration',0))
    if duration<=0 or duration>7200:fail('INVALID_DURATION','音视频时长需在两小时以内。')
    if not any(x in fmt.split(',')for x in ['mov','mp4','matroska','webm','mp3','wav','ogg','flac','aac']):fail('INVALID_FILE','不支持此媒体容器。')
    videos=[x for x in streams if x.get('codec_type')=='video' and not x.get('disposition',{}).get('attached_pic')]
    if videos:
     kind='video';width=videos[0].get('width');height=videos[0].get('height');ext='.webm' if 'webm'in fmt else '.mp4'
    elif any(x.get('codec_type')=='audio' for x in streams):kind='audio';ext='.wav'if fmt=='wav'else '.mp3'if fmt=='mp3'else '.ogg'if fmt=='ogg'else '.m4a'
    else:fail('INVALID_FILE','未检测到音视频轨道。')
   except (subprocess.SubprocessError,KeyError,ValueError,json.JSONDecodeError):fail('INVALID_FILE','文件无法被识别为真实媒体。')
 stored=ident+ext;(DATA/'media'/stored).write_bytes(raw)
 safe=Path(name.replace('\\','/')).name[:150]or('素材'+ext)
 a={'id':ident,'name':safe,'type':kind,'url':f'/oioi/api/assets/{ident}/file','width':width,'height':height,'duration':duration,'createdAt':time.time()}
 with db()as c:c.execute('INSERT INTO assets VALUES(?,?,?,?)',(ident,user,json.dumps(a,ensure_ascii=False),stored))
 return a

def make_project(user,name='未命名项目',ident=None,seed=False):
 p={'id':ident or uid(),'name':name[:100],'version':1,'nodes':[],'edges':[],'messages':[],'settings':{'panX':0,'panY':0,'zoom':1,'grid':True,'minimap':False,'chatExpanded':True,'confirmAi':True},'updatedAt':time.time()}
 if seed:
  a=store_asset(user,'3Z7A6112.jpg',(ROOT/'web/assets/reference.jpg').read_bytes(),'image')
  p['nodes']=[{'id':uid(),'type':'image','title':'3Z7A6112','x':191,'y':107,'width':300,'height':450,'assetId':a['id'],'data':{'sourceWidth':2731,'sourceHeight':4096}},{'id':uid(),'type':'video','title':'视频','x':464,'y':339,'width':534,'height':300}]
 with db()as c:c.execute('INSERT INTO projects VALUES(?,?,?,?)',(p['id'],user,json.dumps(p,ensure_ascii=False),p['version']))
 return p
class CreateProject(BaseModel):name:str=Field(default='未命名项目',min_length=1,max_length=100)
class ProjectSave(BaseModel):
 model_config=ConfigDict(extra='forbid')
 version:int=Field(ge=1);name:str=Field(min_length=1,max_length=100)
 nodes:list=Field(max_length=400);edges:list=Field(max_length=1000);settings:dict;messages:list=Field(max_length=1000)

def validate_project(p,user):
 def check(value,depth=0):
  if depth>30:fail('BAD_DOCUMENT','文档嵌套过深。')
  if isinstance(value,float)and not math.isfinite(value):fail('BAD_DOCUMENT','文档含无效数值。')
  if isinstance(value,list):
   for item in value:check(item,depth+1)
  if isinstance(value,dict):
   for item in value.values():check(item,depth+1)
 check(p)
 ids=set()
 with db()as c:
  for n in p['nodes']:
   if not isinstance(n,dict)or not re.fullmatch(r'[A-Za-z0-9_-]{1,100}',str(n.get('id','')))or n.get('id')in ids:fail('BAD_NODE','节点ID无效或重复。')
   ids.add(n['id'])
   if n.get('type')not in('image','video','audio','text','drawing','group','storyboard'):fail('BAD_NODE','不支持的节点类型。')
   for field in ['x','y','width','height']:
    x=n.get(field)
    if not isinstance(x,(int,float))or not math.isfinite(x)or abs(x)>100000 or(field in('width','height')and x<=0):fail('BAD_NODE','节点尺寸或坐标无效。')
   if n.get('assetId'):asset(c,n['assetId'],user)
   if n.get('data')is not None and not isinstance(n['data'],dict):fail('BAD_NODE','节点数据格式无效。')
   reference=(n.get('data')or{}).get('referenceAssetId')
   if reference:
    ref,_=asset(c,reference,user)
    if ref['type']!='image':fail('INVALID_REFERENCE','首帧引用必须为图片。')
  for m in p['messages']:
   if not isinstance(m,dict)or m.get('role')not in('user','assistant','system')or not isinstance(m.get('content'),str)or len(m['content'])>100000:fail('BAD_MESSAGE','会话消息格式无效。')
   for aid in m.get('attachments',[]):
    if not isinstance(aid,str):fail('BAD_MESSAGE','消息素材引用无效。')
    asset(c,aid,user)
  for e in p['edges']:
   if not isinstance(e,dict)or e.get('from')not in ids or e.get('to')not in ids:fail('BAD_EDGE','连线引用了不存在的节点。')
 if len(json.dumps(p))>3*1024*1024:fail('TOO_LARGE','项目内容过大。')
@app.get('/api/projects')
def list_projects(request:Request):
 with db()as c:items=[json.loads(x[0])for x in c.execute('SELECT payload FROM projects WHERE owner=?',(owner(request),))]
 return {'items':sorted(items,key=lambda x:x['updatedAt'],reverse=True)}
@app.post('/api/projects')
def create_project(body:CreateProject,request:Request):return make_project(owner(request),body.name)
@app.get('/api/projects/{ident}')
def get_project(ident:str,request:Request):
 user=owner(request)
 with db()as c:row=c.execute('SELECT payload FROM projects WHERE id=? AND owner=?',(ident,user)).fetchone()
 if row:return json.loads(row[0])
 if ident==SEED:return make_project(user,ident=SEED,seed=True)
 fail('PROJECT_NOT_FOUND','项目不存在或无权访问。',404)
@app.put('/api/projects/{ident}')
def save_project(ident:str,body:ProjectSave,request:Request):
 user=owner(request);p=body.model_dump();validate_project(p,user)
 with db()as c:
  current=project(c,ident,user)
  if current['version']!=p['version']:fail('VERSION_CONFLICT','项目已在另一窗口更新，请重新载入。',409)
  p.update(id=ident,version=p['version']+1,updatedAt=time.time())
  changed=c.execute('UPDATE projects SET payload=?,version=? WHERE id=? AND owner=? AND version=?',(json.dumps(p,ensure_ascii=False),p['version'],ident,user,current['version']))
  if changed.rowcount!=1:fail('VERSION_CONFLICT','项目版本冲突，请重新载入。',409)
 return p
@app.post('/api/projects/{ident}/duplicate')
def duplicate(ident:str,request:Request):
 user=owner(request)
 with db()as c:p=project(c,ident,user)
 p.update(id=uid(),name=p['name']+' 副本',version=1,updatedAt=time.time())
 with db()as c:c.execute('INSERT INTO projects VALUES(?,?,?,?)',(p['id'],user,json.dumps(p,ensure_ascii=False),1))
 return p
@app.get('/api/assets')
def assets(request:Request,search:str='',type:str=''):
 with db()as c:items=[json.loads(x[0])for x in c.execute('SELECT payload FROM assets WHERE owner=?',(owner(request),))]
 return {'items':[x for x in items if (not type or x['type']==type)and search.casefold()in x['name'].casefold()]}
@app.post('/api/assets')
async def upload(request:Request,file:UploadFile=File(...)):
 raw=await file.read(100*1024*1024+1);return store_asset(owner(request),file.filename or '素材',raw)
@app.get('/api/assets/{ident}/file')
def file_asset(ident:str,request:Request,share:str=''):
 user=owner(request)
 with db()as c:
  if share:
   row=c.execute('SELECT * FROM shares WHERE token=? AND expires>?',(share,time.time())).fetchone()
   if not row:fail('SHARE_EXPIRED','分享已失效。',404)
   p=project(c,row['project'],row['owner'])
   if ident not in referenced_assets(p):fail('ASSET_NOT_FOUND','素材不在分享范围。',404)
   user=row['owner']
  a,path=asset(c,ident,user)
 return FileResponse(path,filename=a['name'],content_disposition_type='inline')
class Crop(BaseModel):
 x:float=Field(ge=0,lt=1);y:float=Field(ge=0,lt=1);width:float=Field(gt=0,le=1);height:float=Field(gt=0,le=1);rotation:int=0
@app.post('/api/assets/{ident}/crop')
def crop(ident:str,body:Crop,request:Request):
 with db()as c:a,path=asset(c,ident,owner(request))
 if a['type']!='image' or body.x+body.width>1.000001 or body.y+body.height>1.000001 or body.rotation not in(0,90,180,270):fail('BAD_CROP','裁剪范围无效。')
 im=Image.open(path);w,h=im.size
 if round(body.width*w)<1 or round(body.height*h)<1:fail('BAD_CROP','裁剪尺寸至少为1像素。')
 im=im.crop((round(body.x*w),round(body.y*h),round((body.x+body.width)*w),round((body.y+body.height)*h))).rotate(-body.rotation,expand=True);out=io.BytesIO();im.save(out,'PNG');return store_asset(owner(request),'裁剪-'+a['name'],out.getvalue(),'image')
class Annotation(BaseModel):strokes:list=Field(max_length=200)
@app.post('/api/assets/{ident}/annotate')
def annotate(ident:str,body:Annotation,request:Request):
 with db()as c:a,path=asset(c,ident,owner(request))
 if a['type']!='image':fail('BAD_TYPE','标注只支持图片。')
 im=Image.open(path).convert('RGBA');d=ImageDraw.Draw(im)
 for s in body.strokes:
  if not isinstance(s,dict)or not re.fullmatch(r'#[0-9a-fA-F]{6}',str(s.get('color',''))):fail('BAD_STROKE','画笔颜色无效。')
  pts=s.get('points',[])
  if not 1<=len(pts)<=10000:fail('BAD_STROKE','标注点数量无效。')
  if any(not isinstance(p,list)or len(p)!=2 or any(not isinstance(v,(int,float))or not math.isfinite(v)or v<0 or v>1 for v in p)for p in pts):fail('BAD_STROKE','标注坐标无效。')
  width=s.get('width',4)
  if not isinstance(width,(int,float))or not math.isfinite(width)or not 1<=width<=200:fail('BAD_STROKE','画笔宽度无效。')
  xy=[(round(x*im.width),round(y*im.height))for x,y in pts]
  if len(xy)==1:xy*=2
  d.line(xy,fill=s['color'],width=round(width),joint='curve')
 out=io.BytesIO();im.save(out,'PNG');return store_asset(owner(request),'标注-'+a['name'],out.getvalue(),'image')

def referenced_assets(p):
 refs=set(n['assetId']for n in p.get('nodes',[])if n.get('assetId'))|set(a for m in p.get('messages',[])for a in m.get('attachments',[])if isinstance(a,str))
 refs.update(n['data']['referenceAssetId']for n in p.get('nodes',[])if isinstance(n.get('data'),dict)and n['data'].get('referenceAssetId'))
 return refs
@app.delete('/api/assets/{ident}')
def delete_asset(ident:str,request:Request):
 user=owner(request)
 with db()as c:
  a,path=asset(c,ident,user)
  for (payload,)in c.execute('SELECT payload FROM projects WHERE owner=?',(user,)):
   if ident in referenced_assets(json.loads(payload)):fail('ASSET_IN_USE','素材正在被项目使用，请先从画布移除节点后再删除。',409)
  c.execute('DELETE FROM assets WHERE id=? AND owner=?',(ident,user))
 try:path.unlink()
 except OSError:pass
 return {'deleted':ident}
@app.get('/api/projects/{ident}/export')
def export_project(ident:str,request:Request):
 with db()as c:
  p=project(c,ident,owner(request));assets=[];buf=io.BytesIO()
  with zipfile.ZipFile(buf,'w',zipfile.ZIP_DEFLATED)as z:
   for aid in referenced_assets(p):
    a,path=asset(c,aid,owner(request));name='assets/'+aid+path.suffix;z.write(path,name);assets.append({**a,'archivePath':name})
   z.writestr('project.json',json.dumps({'format':'oii-local-v1','project':p,'assets':assets},ensure_ascii=False))
 return Response(buf.getvalue(),media_type='application/zip',headers={'Content-Disposition':'attachment; filename="oii-project.zip"'})
@app.post('/api/projects/import')
async def import_project(request:Request,file:UploadFile=File(...)):
 raw=await file.read(120*1024*1024+1)
 if len(raw)>120*1024*1024:fail('TOO_LARGE','导入包过大。')
 try:
  z=zipfile.ZipFile(io.BytesIO(raw));infos=z.infolist()
  if len(infos)>500 or len(set(x.filename for x in infos))!=len(infos)or sum(x.file_size for x in infos)>120*1024*1024:fail('BAD_ARCHIVE','导入包文件数量或体积超限。')
  for x in infos:
   if x.filename.startswith('/')or '..'in Path(x.filename).parts or '\\'in x.filename or x.flag_bits&1 or (x.compress_size and x.file_size/x.compress_size>500):fail('BAD_ARCHIVE','导入包含不安全路径或压缩内容。')
  meta=json.loads(z.read('project.json'));p=meta['project'];mapping={}
  if meta.get('format')!='oii-local-v1':fail('BAD_ARCHIVE','不支持的工程版本。')
  for a in meta.get('assets',[]):
   if not a['archivePath'].startswith('assets/'):fail('BAD_ARCHIVE','素材路径无效。')
   mapping[a['id']]=store_asset(owner(request),a['name'],z.read(a['archivePath']))['id']
  for n in p['nodes']:
   if n.get('assetId'):
    if n['assetId']not in mapping:fail('BAD_ARCHIVE','导入包缺少素材。')
    n['assetId']=mapping[n['assetId']]
   reference=(n.get('data')or{}).get('referenceAssetId')
   if reference:
    if reference not in mapping:fail('BAD_ARCHIVE','导入包缺少首帧素材。')
    n['data']['referenceAssetId']=mapping[reference]
  for m in p.get('messages',[]):m['attachments']=[mapping[x]for x in m.get('attachments',[])if x in mapping]
  p=ProjectSave(**{k:p[k]for k in ('version','name','nodes','edges','settings','messages')}).model_dump();validate_project(p,owner(request));p.update(id=uid(),version=1,updatedAt=time.time())
  with db()as c:c.execute('INSERT INTO projects VALUES(?,?,?,?)',(p['id'],owner(request),json.dumps(p,ensure_ascii=False),1))
  return p
 except (zipfile.BadZipFile,KeyError,ValueError,TypeError,AttributeError):fail('BAD_ARCHIVE','工程包格式无效或文件缺失。')
@app.post('/api/projects/{ident}/share')
def share_project(ident:str,request:Request):
 with db()as c:
  project(c,ident,owner(request));token=secrets.token_urlsafe(32);c.execute('INSERT INTO shares VALUES(?,?,?,?)',(token,owner(request),ident,time.time()+86400))
 return {'url':f'/oioi/shared/{token}'}
@app.get('/api/shared/{token}')
def shared(token:str):
 with db()as c:
  row=c.execute('SELECT * FROM shares WHERE token=? AND expires>?',(token,time.time())).fetchone()
  if not row:fail('SHARE_EXPIRED','分享已失效。',404)
  p=project(c,row['project'],row['owner']);items=[]
  # A canvas share does not disclose private Agent conversations or task state.
  p['messages']=[]
  p['settings']={k:v for k,v in p['settings'].items()if k in('panX','panY','zoom','grid','showDimensions','minimap','strokes')}
  p['settings']['chatExpanded']=False
  for aid in referenced_assets(p):a,_=asset(c,aid,row['owner']);a['url']+='?share='+token;items.append(a)
 return {'project':p,'assets':items}

class StoryShot(BaseModel):
 model_config=ConfigDict(extra='forbid',strict=True,str_strip_whitespace=True)
 title:str=Field(min_length=1,max_length=120)
 prompt:str=Field(min_length=1,max_length=3000)
 kind:Literal['image','video','text']
 duration:int=Field(ge=4,le=15)
 caption:str|None=Field(default=None,max_length=300)
class StoryPlan(BaseModel):
 model_config=ConfigDict(extra='forbid',strict=True,str_strip_whitespace=True)
 title:str=Field(min_length=1,max_length=200)
 shots:list[StoryShot]=Field(min_length=1,max_length=12)
class PlanText(BaseModel):
 model_config=ConfigDict(extra='forbid',strict=True)
 text:str=Field(min_length=2,max_length=60000)
class ModelOutputInvalid(ValueError):pass

def parse_plan(text):
 try:
  if not isinstance(text,str)or len(text)>60000:raise ValueError('invalid length')
  raw=text.strip()
  if raw.startswith('```'):
   fence=re.fullmatch(r'```(?:json)?\s*\n([\s\S]*?)\n```',raw)
   if not fence:raise ValueError('not an entire JSON fence')
   raw=fence.group(1)
  def pairs(values):
   out={}
   for key,value in values:
    if key in out:raise ValueError('duplicate JSON key')
    out[key]=value
   return out
  def constant(value):raise ValueError('invalid JSON constant')
  parsed=json.loads(raw,object_pairs_hook=pairs,parse_constant=constant)
  return StoryPlan.model_validate(parsed).model_dump(exclude_none=True)
 except (ValueError,TypeError,RecursionError)as exc:raise ModelOutputInvalid('分镜计划不符合结构、数量或长度要求。')from exc

@app.post('/api/plans/validate')
def validate_manual_plan(body:PlanText,request:Request):
 owner(request)
 try:return {'plan':parse_plan(body.text)}
 except ModelOutputInvalid:fail('MODEL_OUTPUT_INVALID','请输入完整JSON或完整JSON代码块，标题、镜头数量和字段须符合分镜规范。',422)

class Quote(BaseModel):
 model_config=ConfigDict(extra='forbid')
 projectId:str;kind:str;prompt:str=Field(min_length=1,max_length=12000);assetIds:list[str]=Field(default_factory=list,max_length=10)
 width:int=Field(default=1024,ge=256,le=4096);height:int=Field(default=1024,ge=256,le=4096);duration:int=Field(default=5,ge=2,le=30);count:int=Field(default=1,ge=1,le=4)
 ratio:str='16:9';resolution:str='480p';voice:str=''
 mode:Literal['text','first_frame','first_last','reference']='first_frame'
 structured:bool=False
@app.post('/api/quotes')
def quote(body:Quote,request:Request):
 if body.structured and body.kind!='chat':fail('INVALID_STRUCTURED_KIND','结构化分镜规划只用于Agent对话。')
 cfg=config().get(body.kind)
 if not cfg:fail('UNSUPPORTED','该能力尚未支持。')
 if not cfg['configured']:fail('NOT_CONFIGURED','此能力的服务端密钥、模型或价格未配置，尚不能真实生成。',409)
 with db()as c:
  project(c,body.projectId,owner(request))
  for ident in body.assetIds:asset(c,ident,owner(request))
 if body.kind in('chat','reverse','tts','layers')and body.count!=1:fail('INVALID_COUNT','此操作一次只能提交一个请求，图层结果由真实模型返回。')
 if body.kind=='tts'and body.assetIds:fail('INVALID_REFERENCE','当前配音接口仅支持文本，不会静默忽略参考素材。')
 if body.kind in('chat','reverse','image','layers'):
  with db()as c:
   if any(asset(c,ident,owner(request))[0]['type']!='image'for ident in body.assetIds):fail('INVALID_REFERENCE','当前能力仅支持图片引用，不会忽略其他素材。')
 if body.kind in('reverse','layers')and not body.assetIds:fail('IMAGE_REQUIRED','请先选择参考图片。')
 if body.kind=='video':validate_video(body.model_dump(),owner(request),cfg)
 if body.kind=='video'and body.resolution not in('480p','720p','1080p'):fail('INVALID_SPEC','不支持的视频清晰度。')
 cost=round(cfg['unitCost']*(body.duration if body.kind=='video'else 1)*body.count,6)
 if cfg['unitCost']*(body.duration if body.kind=='video'else 1)>cfg['maxCost']:fail('BUDGET_EXCEEDED','当前模型与规格超过既定单次预算，未提交生成。',409)
 signature=provider_signature(cfg)
 q={'id':uid(),'cost':cost,'kind':body.kind,'expiresAt':time.time()+600,'summary':f'{body.kind} × {body.count}，预计 {cost:g} 元'}
 with db()as c:c.execute('INSERT INTO quotes VALUES(?,?,?,?,?,NULL)',(q['id'],owner(request),json.dumps({**body.model_dump(),'_provider_signature':signature},ensure_ascii=False),cost,q['expiresAt']))
 return q
class Submit(BaseModel):quoteId:str;confirmed:bool=False;idempotencyKey:str=Field(min_length=8,max_length=100)

def save_job(j,user):
 with db()as c:c.execute('UPDATE jobs SET payload=? WHERE id=? AND owner=?',(json.dumps(j,ensure_ascii=False),j['id'],user))
def public_job(j):return {k:v for k,v in j.items()if k not in('providerSignature','completedProviderTasks')}
def new_job(user,kind,projectId=None,cost=0):return {'id':uid(),'kind':kind,'status':'queued','projectId':projectId,'resultAssets':[],'cost':cost,'createdAt':time.time()}
@app.post('/api/jobs')
def submit(body:Submit,request:Request):
 if not body.confirmed:fail('CONFIRM_REQUIRED','请先确认费用。')
 user=owner(request)
 with db()as c:
  c.execute('BEGIN IMMEDIATE');old=c.execute('SELECT payload FROM jobs WHERE owner=? AND request_key=?',(user,body.idempotencyKey)).fetchone()
  if old:return public_job(json.loads(old[0]))
  q=c.execute('SELECT * FROM quotes WHERE id=? AND owner=?',(body.quoteId,user)).fetchone()
  if not q:fail('QUOTE_NOT_FOUND','报价不存在。',404)
  if q['job']:
   old=c.execute('SELECT payload FROM jobs WHERE id=? AND owner=?',(q['job'],user)).fetchone();return public_job(json.loads(old[0]))
  if q['expires']<time.time():fail('QUOTE_EXPIRED','报价已过期，请重新报价。',409)
  payload=json.loads(q['payload']);cfg=config()[payload['kind']]
  current=round(cfg['unitCost']*(payload['duration']if payload['kind']=='video'else 1)*payload['count'],6)
  if not cfg['configured']or current!=q['cost']or payload.get('_provider_signature')!=provider_signature(cfg):fail('QUOTE_CHANGED','配置或费用已变化，请重新报价。',409)
  j=new_job(user,payload['kind'],payload['projectId'],q['cost']);j['providerSignature']=provider_signature(cfg);j['requestedCount']=payload['count'];c.execute('INSERT INTO jobs VALUES(?,?,?,?)',(j['id'],user,json.dumps(j,ensure_ascii=False),body.idempotencyKey));c.execute('UPDATE quotes SET job=? WHERE id=?',(j['id'],q['id']))
 POOL.submit(run_provider,j,user,payload);return public_job(j)
@app.get('/api/jobs')
def jobs(request:Request,projectId:str=''):
 with db()as c:items=[json.loads(x[0])for x in c.execute('SELECT payload FROM jobs WHERE owner=?',(owner(request),))]
 return {'items':[public_job(x)for x in items if not projectId or x.get('projectId')==projectId]}
@app.get('/api/jobs/{ident}')
def job(ident:str,request:Request):
 with db()as c:row=c.execute('SELECT payload FROM jobs WHERE id=? AND owner=?',(ident,owner(request))).fetchone()
 if not row:fail('JOB_NOT_FOUND','任务不存在。',404)
 return public_job(json.loads(row[0]))

def data_uri(user,ident):
 with db()as c:a,path=asset(c,ident,user)
 return 'data:'+('image/png'if a['type']=='image'else mimetypes.guess_type(path.name)[0]or'application/octet-stream')+';base64,'+base64.b64encode(path.read_bytes()).decode()
def safe_download(url):
 # Never fetch loopback/private resources returned by a model.
 for _ in range(4):
  u=urlparse(url)
  if u.scheme!='https' or not u.hostname or u.username or u.password:raise ValueError('unsafe media URL')
  addrs=socket.getaddrinfo(u.hostname,u.port or 443,type=socket.SOCK_STREAM)
  if any(not ipaddress.ip_address(a[4][0]).is_global for a in addrs):raise ValueError('unsafe media address')
  with httpx.stream('GET',url,timeout=60,follow_redirects=False,trust_env=False)as r:
   if r.is_redirect:url=str(r.headers['location']);continue
   r.raise_for_status();parts=[];size=0
   for chunk in r.iter_bytes():
    size+=len(chunk)
    if size>100*1024*1024:raise ValueError('result too large')
    parts.append(chunk)
   return b''.join(parts)
 raise ValueError('too many redirects')
def run_provider(j,user,payload):
 try:
  j['status']='running';save_job(j,user);cfg=config()[payload['kind']];headers={'Authorization':'Bearer '+cfg['key']};kind=payload['kind']
  with httpx.Client(timeout=httpx.Timeout(240,connect=15),trust_env=False)as client:
   if kind in('chat','reverse'):
    content=[{'type':'text','text':payload['prompt']}]
    for aid in payload['assetIds']:content.append({'type':'image_url','image_url':{'url':data_uri(user,aid)}})
    body={'model':cfg['model'],'messages':[{'role':'system','content':'You are a creative production assistant. Do not claim you executed tools or generated media. Return only truthful creative guidance. Never invent product facts.'},{'role':'user','content':content}],'max_tokens':2500}
    if payload.get('structured'):
     body['response_format']={'type':'json_object'}
     body['messages'][0]['content']+=' Return exactly one JSON story plan matching this schema: '+json.dumps(StoryPlan.model_json_schema(),ensure_ascii=False)+'. This is a plan for human review only. Do not execute or claim to execute generation, publish, payments or tools. Do not include any additional fields or prose.'
    r=client.post(cfg['base']+'/chat/completions',headers=headers,json=body);r.raise_for_status();result=r.json();j['text']=result['choices'][0]['message']['content']
    if not isinstance(j['text'],str)or len(j['text'])>100000:raise ModelOutputInvalid('invalid model response')
    if payload.get('structured'):j['plan']=parse_plan(j['text'])
   elif kind in('image','layers'):
    for _ in range(payload['count']):
     body={'model':cfg['model'],'prompt':payload['prompt'],'size':f"{payload['width']}x{payload['height']}",'response_format':'b64_json','watermark':True}
     if payload['assetIds']:body['image']=[data_uri(user,a)for a in payload['assetIds']]
     if kind=='layers':body['layer_decomposition']=True;body['size']='2K'
     r=client.post(cfg['base']+'/images/generations',headers=headers,json=body);r.raise_for_status();result=r.json()
     if not isinstance(result.get('data'),list)or not result['data']:raise ValueError('missing image data')
     for i,item in enumerate(result['data']):
      if kind=='layers'and not('z_index'in item or 'bounding_box'in item):raise ValueError('no semantic layer metadata')
      raw=base64.b64decode(item['b64_json'],validate=True)if item.get('b64_json')else safe_download(item['url']);a=store_asset(user,item.get('name')or f'{kind}-{i+1}.png',raw,'image')
      if kind=='layers':
       a['layer']={k:item.get(k)for k in('name','description','z_index','bounding_box')}
       with db()as c:c.execute('UPDATE assets SET payload=? WHERE id=? AND owner=?',(json.dumps(a,ensure_ascii=False),a['id'],user))
      j['resultAssets'].append(a);save_job(j,user)
   elif kind=='video':
    content=[{'type':'text','text':payload['prompt']}]
    content+=video_content(payload,user)
    body={'model':cfg['model'],'content':content,'duration':payload['duration'],'resolution':payload['resolution'],'ratio':payload['ratio'],'watermark':True}
    for _ in range(payload['count']):
     r=client.post(cfg['base']+'/contents/generations/tasks',headers=headers,json=body);r.raise_for_status();pid=r.json()['id'];j['provider_task_id']=pid;save_job(j,user)
     for n in range(150):
      time.sleep(min(2+n//10,8));r=client.get(cfg['base']+'/contents/generations/tasks/'+pid,headers=headers);r.raise_for_status();v=r.json()
      if v.get('status')=='succeeded':
       a=store_asset(user,'生成视频.mp4',safe_download(v['content']['video_url']));j['resultAssets'].append(a);j.setdefault('completedProviderTasks',[]).append(pid);save_job(j,user);break
      if v.get('status')in('failed','cancelled','expired'):raise ValueError('provider task failed')
     else:raise TimeoutError('video result pending')
   elif kind=='tts':
    r=client.post(cfg['base']+'/audio/speech',headers=headers,json={'model':cfg['model'],'input':payload['prompt'],'voice':payload.get('voice')or'alloy','response_format':'mp3'});r.raise_for_status();j['resultAssets']=[store_asset(user,'配音.mp3',r.content)]
   else:raise ValueError('unsupported provider kind')
  j['status']='succeeded'
 except ModelOutputInvalid:
  j['status']='failed';j['error']={'code':'MODEL_OUTPUT_INVALID','message':'模型输出未通过分镜结构、数量或长度校验，未创建或执行任何镜头。'}
 except Exception as exc:
  j['status']='submission_unknown'if isinstance(exc,(httpx.TimeoutException,TimeoutError))else'failed';j['error']={'code':'PROVIDER_FAILED','message':'模型服务未成功完成。请核对配置、权限与供应商任务记录；系统不会自动重复收费提交。'}
 finally:save_job(j,user)

def validate_video(payload,user,cfg):
 model=cfg['model'].lower();mode=payload.get('mode','first_frame')
 v10=model.startswith('doubao-seedance-1-0')
 known=v10 or model.startswith(('doubao-seedance-2-0','doubao-seedance-2-5'))
 if not known:fail('VIDEO_CAPABILITY_UNKNOWN','当前视频模型的规格尚未验证，暂不提交。请配置受支持的Seedance正式模型。',409)
 if v10 and mode in('first_last','reference'):fail('INVALID_SPEC','Seedance 1.0 仅支持文字与首帧两种模式，暂不支持首尾帧与全能参考。')
 if not 4<=payload['duration']<=15:fail('INVALID_SPEC','当前已验证的视频时长为4–15秒。')
 if payload['ratio']not in('16:9','9:16','1:1','4:3','3:4','adaptive'):fail('INVALID_SPEC','不支持的视频画幅。')
 if ('fast'in model or 'mini'in model)and payload['resolution']=='1080p':fail('INVALID_SPEC','当前模型不支持1080p，未降低规格。')
 # A generic per-second price is valid only for the explicitly priced resolution.
 local=dotenv_values(ROOT/'.env');priced=os.getenv('VIDEO_PRICE_RESOLUTION',local.get('VIDEO_PRICE_RESOLUTION','480p'))or'480p'
 if payload['resolution']!=priced:fail('UNPRICED_SPEC','此清晰度尚未核实单价，未提交生成。',409)
 with db()as c:refs=[asset(c,a,user)for a in payload['assetIds']]
 if mode=='text':
  if refs:fail('INVALID_REFERENCE','文生视频模式仅接受提示词，不可混入参考素材。')
 elif mode in('first_frame','first_last'):
  expected=1 if mode=='first_frame'else 2
  if len(refs)!=expected or any(a['type']!='image'for a,_ in refs):fail('INVALID_REFERENCE','首帧模式需1张图片，首尾帧模式需2张图片，不可混入视频或音频。')
 else:
  if not refs:fail('INVALID_REFERENCE','参考模式需要至少一个素材。')
  if any(a['type']=='video'for a,_ in refs):fail('REFERENCE_STORAGE_REQUIRED','本地视频不能直接传入上游；需先配置公开对象存储或供应商资产库。未发送或丢弃任何引用。',409)
  images=[a for a,_ in refs if a['type']=='image'];audios=[(a,path)for a,path in refs if a['type']=='audio'];v25=model.startswith('doubao-seedance-2-5')
  if len(images)>(30 if v25 else 9)or len(audios)>(10 if v25 else 3):fail('INVALID_REFERENCE','参考素材数量超出当前模型限制。')
  if not v25 and not images:fail('INVALID_REFERENCE','Seedance2.0不能仅使用音频参考。')
  limit=30 if v25 else 15
  if sum(a['duration']or 0 for a,_ in audios)>limit or any(not 2<=(a['duration']or 0)<=limit or path.stat().st_size>15*1024*1024 or path.suffix not in('.mp3','.wav')for a,path in audios):fail('INVALID_REFERENCE','参考音频须为MP3/WAV，时长、数量与大小必须符合模型限制。')
 for a,path in refs:
  if a['type']=='image'and(not 300<=a['width']<=6000 or not 300<=a['height']<=6000 or not .4<=a['width']/a['height']<=2.5):fail('INVALID_REFERENCE','参考图片宽高需300–6000像素，比例0.4–2.5。')
 if sum(path.stat().st_size*4/3 for _,path in refs)>60*1024*1024:fail('TOO_LARGE','参考素材编码后超过请求体限制。')

def video_content(payload,user):
 content=[];mode=payload.get('mode','first_frame')
 for idx,aid in enumerate(payload['assetIds']):
  with db()as c:a,_=asset(c,aid,user)
  typ={'image':'image_url','audio':'audio_url'}[a['type']]
  role='reference_'+a['type']if mode=='reference'else'first_frame'if idx==0 else'last_frame'
  content.append({'type':typ,typ:{'url':data_uri(user,aid)},'role':role})
 return content

@app.post('/api/jobs/{ident}/resume')
def resume(ident:str,request:Request):
 user=owner(request);cfg=config()['video']
 with db()as c:
  c.execute('BEGIN IMMEDIATE');row=c.execute('SELECT payload FROM jobs WHERE id=? AND owner=?',(ident,user)).fetchone()
  if not row:fail('JOB_NOT_FOUND','任务不存在。',404)
  j=json.loads(row[0])
  if j['kind']!='video'or not j.get('provider_task_id'):fail('NOT_RESUMABLE','没有可续查的视频任务ID；同步调用不自动重发。',409)
  if not cfg['configured']or j.get('providerSignature')!=provider_signature(cfg):fail('CONFIG_CHANGED','服务配置与原任务不一致，不能续查。',409)
  if j['status']not in('submission_unknown','interrupted','failed'):return public_job(j)
  j['status']='running';j.pop('error',None);c.execute('UPDATE jobs SET payload=? WHERE id=?',(json.dumps(j,ensure_ascii=False),ident))
 POOL.submit(query_existing_video,j,user);return public_job(j)

def query_existing_video(j,user):
 # GET only: this worker never creates a generation or incurs a second submission.
 try:
  cfg=config()['video']
  if j.get('providerSignature')!=provider_signature(cfg):raise ValueError('config changed')
  pid=j['provider_task_id']
  if not re.fullmatch(r'[A-Za-z0-9_-]{1,200}',pid):raise ValueError('invalid task id')
  with httpx.Client(timeout=30,trust_env=False)as client:
   for n in range(150):
    r=client.get(cfg['base']+'/contents/generations/tasks/'+pid,headers={'Authorization':'Bearer '+cfg['key']});r.raise_for_status();v=r.json()
    if v.get('status')=='succeeded':
     if pid not in j.get('completedProviderTasks',[]):
      a=store_asset(user,'续查视频.mp4',safe_download(v['content']['video_url']));j['resultAssets'].append(a);j.setdefault('completedProviderTasks',[]).append(pid)
     if len(j['resultAssets'])>=j.get('requestedCount',1):j['status']='succeeded'
     else:j['status']='interrupted';j['error']={'code':'PARTIAL_RESULT','message':'已恢复现有镜头，其余候选未重新提交。请另行报价确认。'}
     save_job(j,user);return
    if v.get('status')in('failed','cancelled','expired'):raise ValueError('provider terminal failure')
    time.sleep(min(2+n//10,8))
  raise TimeoutError('pending')
 except Exception:
  j['status']='submission_unknown';j['error']={'code':'QUERY_INCOMPLETE','message':'已有任务尚未成功核对。可稍后再次续查，不会重新创建生成任务。'};save_job(j,user)

class MediaRequest(BaseModel):assetId:str;start:float=Field(default=0,ge=0);end:float|None=Field(default=None,gt=0);audioAssetId:str|None=None

def run_media(j,user,payload,kind):
 try:
  j['status']='running';save_job(j,user)
  with db()as c:a,path=asset(c,payload['assetId'],user)
  ext='.wav'if kind=='extract-audio'else'.mp4'if a['type']=='video'else'.wav'
  with tempfile.TemporaryDirectory(dir=DATA)as tmp:
   target=Path(tmp)/('result'+ext);args=['ffmpeg','-nostdin','-v','error','-y','-protocol_whitelist','file,pipe']
   if kind=='trim':
    if payload.get('end')is None or payload['end']<=payload['start']or payload['end']>a['duration']+.1:raise ValueError('invalid trim')
    args+=['-ss',str(payload['start']),'-i',str(path),'-t',str(payload['end']-payload['start'])]
   else:args+=['-i',str(path)]
   if kind=='extract-audio':args+=['-vn','-c:a','pcm_s16le']
   elif kind=='replace-audio':
    with db()as c:audio,audio_path=asset(c,payload['audioAssetId'],user)
    if audio['type']!='audio':raise ValueError('not audio')
    args+=['-i',str(audio_path),'-map','0:v:0','-map','1:a:0','-c:v','libx264','-c:a','aac','-shortest']
   elif a['type']=='video':args+=['-c:v','libx264','-preset','fast','-c:a','aac']
   args+=[str(target)];subprocess.run(args,capture_output=True,timeout=180,check=True);j['resultAssets']=[store_asset(user,kind+ext,target.read_bytes())];j['status']='succeeded'
 except Exception:j['status']='failed';j['error']={'code':'MEDIA_FAILED','message':'媒体处理失败，请核对轨道、片段范围或文件格式。'}
 finally:save_job(j,user)

def submit_media(body,request,kind):
 if not shutil.which('ffmpeg'):fail('MEDIA_UNAVAILABLE','未安装ffmpeg，无法执行媒体处理。',409)
 user=owner(request)
 with db()as c:
  a,_=asset(c,body.assetId,user)
  if a['type']not in('audio','video')or(kind!='trim'and a['type']!='video'):fail('BAD_TYPE','请选择正确的音视频素材。')
  if kind=='replace-audio':asset(c,body.audioAssetId,user)
  if kind=='trim'and (body.end is None or body.end<=body.start or body.end>float(a.get('duration')or 0)+.1):fail('BAD_RANGE','剪辑范围超出素材时长。')
  j=new_job(user,kind);c.execute('INSERT INTO jobs VALUES(?,?,?,NULL)',(j['id'],user,json.dumps(j,ensure_ascii=False)))
 POOL.submit(run_media,j,user,body.model_dump(),kind);return j
@app.post('/api/media/trim')
def trim(body:MediaRequest,request:Request):return submit_media(body,request,'trim')
@app.post('/api/media/extract-audio')
def extract(body:MediaRequest,request:Request):return submit_media(body,request,'extract-audio')
@app.post('/api/media/replace-audio')
def replace(body:MediaRequest,request:Request):return submit_media(body,request,'replace-audio')

@app.get('/{path:path}')
def frontend(path:str):
 if path.startswith(('api/','data/','.')):fail('NOT_FOUND','未找到页面。',404)
 if path.startswith(('space/','shared/'))or not path:path='index.html'
 target=(ROOT/'web'/path).resolve();web=(ROOT/'web').resolve()
 if not target.is_relative_to(web)or not target.is_file()or target==(web/'assets/reference.jpg').resolve():fail('NOT_FOUND','未找到文件。',404)
 return FileResponse(target)
