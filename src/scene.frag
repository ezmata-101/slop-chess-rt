#version 300 es
precision highp float;
out vec4 outColor;
uniform vec2 uResolution;
uniform vec3 uCamera;
uniform vec3 uTarget;
uniform vec4 uPieces[32];
uniform int uCount;
uniform vec2 uSelected;
uniform vec2 uChecked;
uniform vec2 uLastFrom;
uniform vec2 uLastTo;
uniform vec2 uLegal[32];
uniform int uLegalCount;
uniform vec4 uLightPositions[4];
uniform vec4 uLightColors[4];
uniform int uLightCount;
uniform sampler2D uPrevious;
uniform int uSample;
uniform int uDebug;

const float PI = 3.14159265;
struct Hit { float t; vec3 n; int mat; vec3 p; };
void saveHit(inout Hit h, float t, vec3 n, int mat, vec3 ro, vec3 rd) {
  if (t > .001 && t < h.t) { h.t = t; h.n = n; h.mat = mat; h.p = ro + rd * t; }
}
void sphere(inout Hit h, vec3 ro, vec3 rd, vec3 c, float r, int mat) {
  vec3 oc = ro-c; float b = dot(oc,rd); float d = b*b-dot(oc,oc)+r*r;
  if (d < 0.) return;
  float t = -b-sqrt(d);
  if (t <= .001) t = -b+sqrt(d);
  if(t > .001 && t < h.t) saveHit(h,t,normalize(ro+rd*t-c),mat,ro,rd);
}
void cone(inout Hit h, vec3 ro, vec3 rd, vec3 center, float y0, float y1, float r0, float r1, int mat) {
  vec3 o=ro-center; float k=(r1-r0)/(y1-y0); float r=r0+k*(o.y-y0);
  float a=dot(rd.xz,rd.xz)-k*k*rd.y*rd.y;
  float b=dot(o.xz,rd.xz)-r*k*rd.y;
  float c=dot(o.xz,o.xz)-r*r; float d=b*b-a*c;
  if(d>=0. && abs(a)>.00001) {
    float q=sqrt(d);
    for(int j=0;j<2;j++) {
      float t=(-b+(j==0?-q:q))/a; float y=o.y+t*rd.y;
      if(t>.001 && y>=y0 && y<=y1 && t<h.t) {
        vec3 p=o+t*rd;
        saveHit(h,t,normalize(vec3(p.x,-k*(r0+k*(y-y0)),p.z)),mat,ro,rd);
      }
    }
  }
  if(abs(rd.y)>.00001) {
    float t=(y1-o.y)/rd.y; vec2 p=o.xz+t*rd.xz;
    if(dot(p,p)<r1*r1) saveHit(h,t,vec3(0,1,0),mat,ro,rd);
    t=(y0-o.y)/rd.y; p=o.xz+t*rd.xz;
    if(dot(p,p)<r0*r0) saveHit(h,t,vec3(0,-1,0),mat,ro,rd);
  }
}
void smoothCone(inout Hit h, vec3 ro, vec3 rd, vec3 center, float y0, float y1, float r0, float r1, float slope0, float slope1, int mat) {
  float previous=h.t;
  cone(h,ro,rd,center,y0,y1,r0,r1,mat);
  if(h.t<previous && abs(h.n.y)<.999) {
    vec3 p=h.p-center;
    float slope=mix(slope0,slope1,clamp((p.y-y0)/(y1-y0),0.,1.));
    vec2 radial=normalize(p.xz);
    h.n=normalize(vec3(radial.x,-slope,radial.y));
  }
}
void box(inout Hit h, vec3 ro, vec3 rd, vec3 center, vec3 size, int mat) {
  vec3 inv=1.0/rd; vec3 a=(center-size-ro)*inv; vec3 b=(center+size-ro)*inv;
  vec3 lo=min(a,b), hi=max(a,b); float near=max(max(lo.x,lo.y),lo.z); float far=min(min(hi.x,hi.y),hi.z);
  if(far>=max(near,.001) && near<h.t) {
    vec3 n=vec3(0);
    if(near==lo.x)n=vec3(-sign(rd.x),0,0); else if(near==lo.y)n=vec3(0,-sign(rd.y),0); else n=vec3(0,0,-sign(rd.z));
    saveHit(h,near,n,mat,ro,rd);
  }
}
void clipPlane(vec3 o, vec3 rd, vec3 n, float limit, inout float near, inout float far, inout vec3 normal) {
  float origin=dot(o,n)-limit;
  float direction=dot(rd,n);
  if(abs(direction)<.00001) {
    if(origin>0.) far=-1.;
    return;
  }
  float t=-origin/direction;
  if(direction<0.) {
    if(t>near) { near=t; normal=normalize(n); }
  } else far=min(far,t);
}
void bevelBox(inout Hit h, vec3 ro, vec3 rd, vec3 center, vec3 size, float bevel, int mat) {
  vec3 o=ro-center;
  float near=-1e5, far=1e5;
  vec3 normal=vec3(0);
  for(int axis=0;axis<3;axis++) {
    vec3 n=vec3(0);
    n[axis]=1.;
    clipPlane(o,rd,n,size[axis],near,far,normal);
    clipPlane(o,rd,-n,size[axis],near,far,normal);
  }
  for(int i=0;i<2;i++) {
    float s=i==0?-1.:1.;
    clipPlane(o,rd,vec3(s,1,0),size.x+size.y-bevel,near,far,normal);
    clipPlane(o,rd,vec3(0,1,s),size.z+size.y-bevel,near,far,normal);
    clipPlane(o,rd,vec3(s,-1,0),size.x+size.y-bevel,near,far,normal);
    clipPlane(o,rd,vec3(0,-1,s),size.z+size.y-bevel,near,far,normal);
  }
  if(near>0. && near<=far) saveHit(h,near,normal,mat,ro,rd);
}
bool bound(vec3 ro, vec3 rd, vec3 c) {
  vec3 oc=ro-(c+vec3(0,.62,0)); float b=dot(oc,rd);
  return b*b-dot(oc,oc)+.91 > 0. && b < .9;
}
float ellipsoidDistance(vec3 p, vec3 radius) {
  float k0=length(p/radius);
  float k1=length(p/(radius*radius));
  return k0*(k0-1.)/max(k1,.0001);
}
float smoothUnion(float a, float b, float radius) {
  float blend=clamp(.5+.5*(b-a)/radius,0.,1.);
  return mix(b,a,blend)-radius*blend*(1.-blend);
}
float capsuleDistance(vec3 p, vec3 a, vec3 b, float radius) {
  vec3 ab=b-a;
  return length(p-a-ab*clamp(dot(p-a,ab)/dot(ab,ab),0.,1.))-radius;
}
float knightDistance(vec3 p) {
  vec3 neck=p-vec3(-.07,.50,0);
  neck.xy=vec2(neck.x+.18*neck.y,neck.y);
  float shape=ellipsoidDistance(neck,vec3(.22,.43,.16));
  shape=smoothUnion(shape,ellipsoidDistance(p-vec3(-.21,.69,0),vec3(.095,.29,.145)),.065);

  vec3 head=p-vec3(.035,.865,0);
  head.xy=vec2(.866*head.x-.5*head.y,.5*head.x+.866*head.y);
  shape=smoothUnion(shape,ellipsoidDistance(head,vec3(.255,.145,.13)),.08);
  shape=smoothUnion(shape,ellipsoidDistance(p-vec3(.24,.755,0),vec3(.105,.09,.11)),.045);
  for(int side=-1;side<=1;side+=2) {
    float z=float(side);
    vec3 ear=p-vec3(-.105,1.055,z*.075);
    float taper=clamp(.5-ear.y/.18,0.,1.);
    shape=smoothUnion(shape,ellipsoidDistance(ear,vec3(mix(.012,.05,taper),.09,mix(.012,.041,taper))),.025);
    shape=max(shape,-ellipsoidDistance(p-vec3(.015,.91,z*.127),vec3(.026,.023,.019)));
    shape=max(shape,-ellipsoidDistance(p-vec3(.255,.79,z*.105),vec3(.020,.015,.015)));
  }
  for(int i=0;i<5;i++) {
    float y=.46+float(i)*.07;
    float groove=capsuleDistance(vec3(p.xy,0),vec3(-.20,y,0),vec3(-.11,y+.045,0),.009);
    shape=max(shape,-max(groove,.11-abs(p.z)));
  }
  return shape;
}
void knight(inout Hit h, vec3 ro, vec3 rd, vec3 center, int mat, bool shadow) {
  vec3 o=ro-center;
  vec3 safeDir=sign(rd)*max(abs(rd),vec3(.00001))+vec3(equal(rd,vec3(0)))*.00001;
  vec3 a=(vec3(-.4,.20,-.24)-o)/safeDir;
  vec3 b=(vec3(.4,1.22,.24)-o)/safeDir;
  vec3 lo=min(a,b), hi=max(a,b);
  float t=max(max(max(lo.x,lo.y),lo.z),.001);
  float end=min(min(min(hi.x,hi.y),hi.z),h.t);
  for(int i=0;i<100;i++) {
    if(t>end) break;
    vec3 p=o+rd*t;
    float distance=knightDistance(p);
    if(distance<.0008) {
      vec3 normal=vec3(0,1,0);
      if(!shadow) {
        float e=.001;
        normal=normalize(vec3(
          knightDistance(p+vec3(e,0,0))-knightDistance(p-vec3(e,0,0)),
          knightDistance(p+vec3(0,e,0))-knightDistance(p-vec3(0,e,0)),
          knightDistance(p+vec3(0,0,e))-knightDistance(p-vec3(0,0,e))));
      }
      saveHit(h,t,normal,mat,ro,rd);
      break;
    }
    t+=max(distance*.75,.001);
  }
}
void piece(inout Hit h, vec3 ro, vec3 rd, vec3 c, int type, int mat, bool shadow) {
  if(!bound(ro,rd,c))return;
  cone(h,ro,rd,c,0.,.025,.30,.34,mat);
  cone(h,ro,rd,c,.025,.075,.34,.34,mat);
  cone(h,ro,rd,c,.075,.13,.34,.30,mat);
  cone(h,ro,rd,c,.13,.16,.30,.30,mat);
  cone(h,ro,rd,c,.16,.22,.30,.25,mat);
  if(type==1) {
    smoothCone(h,ro,rd,c,.22,.33,.23,.19,-.364,-.357,mat);
    smoothCone(h,ro,rd,c,.33,.43,.19,.155,-.357,-.30,mat);
    smoothCone(h,ro,rd,c,.43,.53,.155,.13,-.30,-.25,mat);
    cone(h,ro,rd,c,.53,.56,.15,.19,mat);
    cone(h,ro,rd,c,.56,.59,.19,.17,mat);
    sphere(h,ro,rd,c+vec3(0,.72,0),.15,mat);
  } else if(type==2) {
    smoothCone(h,ro,rd,c,.22,.34,.23,.195,-.292,-.202,mat);
    smoothCone(h,ro,rd,c,.34,.61,.195,.165,-.202,.007,mat);
    smoothCone(h,ro,rd,c,.61,.73,.165,.18,.007,.125,mat);
    cone(h,ro,rd,c,.73,.76,.18,.26,mat);
    cone(h,ro,rd,c,.76,.83,.26,.26,mat);
    cone(h,ro,rd,c,.83,.92,.26,.24,mat);
    for(int i=0;i<4;i++){ float a=float(i)*PI*.5; box(h,ro,rd,c+vec3(cos(a)*.19,.96,sin(a)*.19),vec3(.07,.07,.07),mat); }
  } else if(type==3) {
    knight(h,ro,rd,c,mat==1?6:7,shadow);
  } else {
    float height=type==4?.91:(type==5?1.03:1.11);
    cone(h,ro,rd,c,.22,.30,.25,.22,mat);
    float middle=mix(.30,height-.30,.48);
    float lowerSlope=-.07/(middle-.30);
    float upperSlope=-.03/(height-.30-middle);
    float middleSlope=(lowerSlope+upperSlope)*.5;
    smoothCone(h,ro,rd,c,.30,middle,.22,.15,lowerSlope,middleSlope,mat);
    smoothCone(h,ro,rd,c,middle,height-.30,.15,.12,middleSlope,upperSlope,mat);
    cone(h,ro,rd,c,height-.30,height-.25,.12,.19,mat);
    cone(h,ro,rd,c,height-.25,height-.19,.19,.22,mat);
    if(type==4) {
      smoothCone(h,ro,rd,c,height-.19,height-.12,.18,.165,-.214,-.482,mat);
      smoothCone(h,ro,rd,c,height-.12,height-.04,.165,.105,-.482,-.958,mat);
      smoothCone(h,ro,rd,c,height-.04,height+.02,.105,.035,-.958,-1.167,mat);
      sphere(h,ro,rd,c+vec3(0,height+.04,0),.055,mat);
    } else if(type==5) {
      cone(h,ro,rd,c,height-.19,height-.03,.15,.24,mat);
      cone(h,ro,rd,c,height-.03,height,.24,.21,mat);
      for(int i=0;i<6;i++) {
        float a=float(i)*PI/3.;
        sphere(h,ro,rd,c+vec3(cos(a)*.20,height+.01,sin(a)*.20),.035,mat);
      }
      sphere(h,ro,rd,c+vec3(0,height+.055,0),.075,mat);
    } else {
      cone(h,ro,rd,c,height-.19,height,.16,.23,mat);
      box(h,ro,rd,c+vec3(0,height+.10,0),vec3(.045,.13,.045),mat);
      box(h,ro,rd,c+vec3(0,height+.13,0),vec3(.11,.04,.045),mat);
    }
  }
}
Hit trace(vec3 ro, vec3 rd, bool shadow) {
  Hit h=Hit(1e5,vec3(0),0,vec3(0));
  bevelBox(h,ro,rd,vec3(0,-.17,0),vec3(4.37,.17,4.37),.055,3);
  bevelBox(h,ro,rd,vec3(0,-.37,0),vec3(4.53,.20,4.53),.08,4);
  if(rd.y<-.00001) { float t=(-.79-ro.y)/rd.y; if(t>0.) saveHit(h,t,vec3(0,1,0),5,ro,rd); }
  for(int i=0;i<32;i++) { if(i>=uCount)break; vec4 p=uPieces[i]; piece(h,ro,rd,vec3(p.x,p.w,p.y),int(abs(p.z)),p.z>0.?1:2,shadow); }
  return h;
}
float noise(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float wood(vec2 p) {
  float g=sin(p.x*22.+sin(p.y*1.3)*1.8+sin(p.x*2.7+p.y)*.8);
  return .90+.07*g+.03*sin(p.x*55.+p.y*2.);
}
bool glyph(vec2 uv, int index) {
  if(index<0 || index>15 || any(lessThan(uv,vec2(0))) || any(greaterThanEqual(uv,vec2(1)))) return false;
  const int font[16]=int[16](11245,27566,14627,27502,31143,31140,14699,23533,
    11415,25255,25230,23497,31118,14762,29330,10922);
  ivec2 pixel=ivec2(floor(uv*vec2(3,5)));
  return ((font[index] >> (14-pixel.y*3-pixel.x)) & 1)!=0;
}
vec3 material(Hit h) {
  vec3 p=h.p;
  if(h.mat==1 || h.mat==6) return vec3(.76,.67,.53);
  if(h.mat==2 || h.mat==7) {
    vec2 local=p.xz-(floor(p.xz+4.)-3.5);
    return vec3(.055,.027,.014)*wood(vec2(length(local)*3.+p.y*.4,p.y));
  }
  if(h.mat==5) return vec3(.12,.075,.045)*wood(p.xz*.55);
  if(h.mat==4) return vec3(.105,.048,.022)*wood(p.xz);
  if(abs(p.x)<4. && abs(p.z)<4. && h.n.y>.5) {
    vec2 sq=floor(p.xz+4.); float parity=mod(sq.x+sq.y,2.);
    vec3 col=mix(vec3(.67,.48,.29),vec3(.16,.065,.026),parity)*wood(p.xz);
    vec2 center=sq-3.5;
    if(distance(center,uLastFrom)<.1 || distance(center,uLastTo)<.1) col=mix(col,vec3(.66,.53,.24),.32);
    if(distance(center,uSelected)<.1) col=mix(col,vec3(.83,.65,.26),.55);
    if(distance(center,uChecked)<.1) col=mix(col,vec3(.62,.045,.025),.65);
    for(int i=0;i<32;i++){if(i>=uLegalCount)break; if(distance(center,uLegal[i])<.1 && length(p.xz-center)<.105) col=mix(col,vec3(.82,.72,.45),.8);}
    return col;
  }
  float edge=max(abs(p.x),abs(p.z)); vec3 col=vec3(.14,.059,.025)*wood(p.xz);
  if(h.n.y>.5 && edge>4.12 && edge<4.15)col=vec3(.55,.32,.12);
  if(h.n.y>.9 && abs(p.z)>4.16 && abs(p.z)<4.34 && abs(p.x)<4.) {
    int file=int(floor(p.x+4.));
    vec2 uv=vec2((p.x-(float(file)-3.5))/.14+.5,(abs(p.z)-4.25)/.15+.5);
    if(glyph(uv,file)) col=vec3(.64,.42,.20);
  }
  if(h.n.y>.9 && abs(p.x)>4.16 && abs(p.x)<4.34 && abs(p.z)<4.) {
    int rank=7-int(floor(p.z+4.));
    vec2 uv=vec2((p.z-(3.5-float(rank)))/.14+.5,(abs(p.x)-4.25)/.15+.5);
    if(glyph(uv,8+rank)) col=vec3(.64,.42,.20);
  }
  return col;
}
float random(inout vec2 seed) {
  float value=noise(seed);
  seed+=vec2(17.37,43.91);
  return value;
}
vec3 environment(vec3 direction) {
  float sky=clamp(direction.y*.5+.5,0.,1.);
  return mix(vec3(.045,.033,.026),vec3(.32,.35,.37),sky);
}
float roughness(Hit h) {
  if(h.mat==1 || h.mat==6) return .24;
  if(h.mat==2) return .28;
  if(h.mat==7) return .36;
  if(h.mat==5) return .48;
  return .32;
}
vec3 directLight(Hit h, vec3 viewDir, inout vec2 seed, bool shadows) {
  vec3 base=material(h);
  vec3 result=vec3(0.);
  float r=roughness(h);
  float alpha=r*r;
  for(int i=0;i<4;i++) {
    if(i>=uLightCount) break;
    vec2 disk=vec2(random(seed),random(seed))*2.-1.;
    vec3 lightPos=uLightPositions[i].xyz+vec3(disk.x,0.,disk.y)*1.4;
    vec3 delta=lightPos-h.p;
    float distanceToLight=length(delta);
    vec3 l=delta/distanceToLight;
    float nl=max(dot(h.n,l),0.);
    float nv=max(dot(h.n,viewDir),.001);
    if(nl<=0. || uLightPositions[i].w<=0.) continue;
    if(shadows && uLightColors[i].w>.5) {
      Hit obstruction=trace(h.p+h.n*.006,l,true);
      if(obstruction.t<distanceToLight) continue;
    }
    vec3 halfway=normalize(l+viewDir);
    float nh=max(dot(h.n,halfway),0.);
    float vh=max(dot(viewDir,halfway),0.);
    float a2=alpha*alpha;
    float denom=nh*nh*(a2-1.)+1.;
    float distribution=a2/(PI*denom*denom+.00001);
    float k=(r+1.)*(r+1.)/8.;
    float geometry=(nv/(nv*(1.-k)+k))*(nl/(nl*(1.-k)+k));
    vec3 fresnel=vec3(.04)+(1.-vec3(.04))*pow(1.-vh,5.);
    vec3 brdf=(1.-fresnel)*base/PI+distribution*geometry*fresnel/(4.*nv*nl+.0001);
    vec3 lightColor=pow(uLightColors[i].rgb,vec3(2.2));
    result+=brdf*nl*lightColor*uLightPositions[i].w*85./(distanceToLight*distanceToLight);
  }
  return result;
}
void main() {
  vec2 seed=gl_FragCoord.xy+float(uSample)*vec2(31.73,71.19);
  vec2 jitter=vec2(random(seed),random(seed))-.5;
  vec2 uv=(gl_FragCoord.xy+jitter-.5*uResolution)/uResolution.y;
  vec3 forward=normalize(uTarget-uCamera); vec3 right=normalize(cross(forward,vec3(0,1,0))); vec3 up=cross(right,forward);
  vec3 rd=normalize(forward*1.5+uv.x*right+uv.y*up);
  Hit h=trace(uCamera,rd,false);
  vec3 color=environment(rd);
  if(h.mat!=0) {
    vec3 base=material(h);
    vec3 direct=directLight(h,-rd,seed,true);
    vec3 ambient=base*mix(vec3(.045,.035,.028),vec3(.16,.17,.18),max(h.n.y,0.));
    vec3 reflectedDir=reflect(rd,h.n);
    if(h.mat==1 || h.mat==2 || h.mat==6 || h.mat==7) {
      vec3 tangent=normalize(cross(reflectedDir,abs(reflectedDir.y)<.9?vec3(0,1,0):vec3(1,0,0)));
      vec3 bitangent=cross(reflectedDir,tangent);
      float angle=2.*PI*random(seed);
      float radius=roughness(h)*sqrt(random(seed));
      vec3 glossy=normalize(reflectedDir+radius*(cos(angle)*tangent+sin(angle)*bitangent));
      if(dot(glossy,h.n)>0.) reflectedDir=glossy;
    }
    Hit reflected=trace(h.p+h.n*.006,reflectedDir,false);
    vec3 reflectedColor=environment(reflectedDir);
    if(reflected.mat!=0) {
      reflectedColor=material(reflected)*.10+directLight(reflected,-reflectedDir,seed,false);
    }
    float fresnel=.04+.96*pow(1.-max(dot(-rd,h.n),0.),5.);
    vec3 reflection=reflectedColor*fresnel*(1.-roughness(h)*.65);
    color=ambient+direct+reflection;
    if(uDebug==1) color=h.n*.5+.5;
    else if(uDebug==2) color=base;
    else if(uDebug==3) color=vec3(exp(-h.t*.09));
    else if(uDebug==4) color=direct;
    else if(uDebug==5) color=reflection;
  }
  vec3 previous=texelFetch(uPrevious,ivec2(gl_FragCoord.xy),0).rgb*4.;
  color=mix(previous,color,1./float(uSample+1));
  outColor=vec4(color*.25,1.);
}
