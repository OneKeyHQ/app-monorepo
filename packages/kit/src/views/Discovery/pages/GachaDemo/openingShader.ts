// cspell:ignore softbox fract
import { cardFinish } from './cardSurface';

// Seconds on the shader timeline.
export const TEAR_START = 0.88;
export const REVEAL_PEAK = 2.55;
export const OPENING_END = 3.65;
export const PARTICLES_END = 4.45;

export const openingShader = `
uniform float2 viewport;
uniform float3 resultFrame; // Center Y, fitted width and fitted height in layout points.
uniform float lightTheme;
uniform float2 foilSize;
uniform float2 cardSize;
uniform float2 backSize;
uniform float2 cardOrigin;
uniform float cornerRatio;
uniform float2 backOrigin;
uniform shader foilImage;
uniform shader prizeImage;
uniform shader backImage;
uniform float time;
uniform float2 tilt;
uniform float flipAngle;
uniform float pageOffset;
uniform float particleSeed;
uniform float inspecting;
uniform float ambientTime;
${cardFinish}

float2 turn(float2 p, float angle) {
  float c = cos(angle), s = sin(angle);
  return float2(c*p.x-s*p.y, s*p.x+c*p.y);
}
float seam(float x) {
  // A shallow tear caught just below the crimp. Fine burrs follow the cut.
  return .094+.026*x+.004*sin(x*28.)+.0025*sin(x*81.)+.0018*sin(x*189.);
}
float softBox(float2 p, float2 halfSize, float radius, float blur) {
  float2 d = abs(p)-halfSize+radius;
  float distance = length(max(d,0.))+min(max(d.x,d.y),0.)-radius;
  return 1.-smoothstep(-blur,blur,distance);
}
// Printed reverse used when the catalog has no back photo ready for this reveal.
float3 engravedBack(float2 uv, float2 size, float light, float aa) {
  float2 paper = size/min(size.x,size.y);
  float2 p = (uv-.5)*paper;
  float2 corner = abs(p)-(.5*paper-.048);
  float margin = .014-length(max(corner+.014,0.))-min(max(corner.x+.014,corner.y+.014),0.);
  float frame = 1.-smoothstep(.001,.001+aa,abs(margin));
  float inset = smoothstep(.009,.009+aa,margin);

  // Fine interleaved curves, printed in opposite corners like an engraved banknote.
  float2 curl = (p.y < 0. ? -p : p)-paper*float2(.43,.57);
  float radius = length(curl);
  float wave = radius+.035*sin(8.*curl.x+5.*curl.y);
  float lines = abs(fract(wave/.030)-.5)*.030;
  float engraving = (1.-smoothstep(.001,.001+aa,lines))*(1.-smoothstep(.30,.66,radius))*inset;
  engraving *= 1.-smoothstep(.005,.016,aa);
  float3 ink = mix(float3(.025,.079,.085),float3(.055,.16,.16),1.-smoothstep(0.,.78,length(p)));
  ink += float3(.07,.16,.14)*engraving;

  // A small die-stamped compass rose with alternating facets in a scalloped seal.
  float r = length(p);
  float angle = atan(p.y,p.x+.00001);
  float rose = .157+.010*cos(12.*angle);
  float ring = min(abs(r-rose),abs(r-.130));
  float stamp = 1.-smoothstep(.0018,.0018+aa,ring);
  float2 arm = abs(p);
  arm = float2(max(arm.x,arm.y),min(arm.x,arm.y));
  float star = 1.-smoothstep(.097-aa,.097+aa,arm.x+3.4*arm.y);
  float facet = .57+.43*smoothstep(-aa,aa,sin(4.*angle)*r);
  float reflDist = p.x+.40*p.y-.28*light;
  float reflection = exp(-12.*reflDist*reflDist);
  float3 foil = mix(float3(.46,.39,.26),float3(.91,.85,.66),reflection);
  return mix(ink,foil,max(.52*frame,max(.82*stamp,star*facet)));
}

// Sample one intersection of the viewing ray with the rolled seal.
// Arc length maps back to the original crimp so its ridges turn with the foil.
half4 sealSurface(float2 texel, float angle, float bend, float coverage, float aa) {
  if (coverage <= 0. || texel.y < 0.) return half4(0.);
  float cutY = seam(clamp(texel.x,0.,1.));
  if (texel.y > cutY+aa) return half4(0.);
  half4 ink = foilImage.eval(texel*foilSize);
  float facing = cos(angle);
  float3 normal = float3(-.22*sin(angle),-.975*sin(angle),facing);
  float g = abs(dot(normal,float3(-.24,-.57,.786)));
  g *= g; g *= g; g *= g; g *= g;
  float printed = dot(ink.rgb,float3(.25,.56,.19));
  float3 outer = ink.rgb*(.79+.21*max(facing,0.))+ink.a*g*.24;
  float3 reflected = reflect(float3(0.,0.,-1.),normal);
  float softbox = smoothstep(-.37,.45,reflected.y);
  float stripLight = exp(-24.*(reflected.y-.65)*(reflected.y-.65));
  float crimp = .032*cos(texel.x*394.)*(1.-smoothstep(.05,.09,texel.y));
  float3 lining = float3(.85,.88,.89)*(ink.a*(.26+.45*softbox+.25*stripLight+crimp)+.18*printed);
  float3 surface = mix(outer,lining,smoothstep(-.08,.08,-facing));
  float edge = 1.-smoothstep(0.,.003+aa,abs(texel.y-cutY));
  surface = mix(ink.rgb,surface+ink.a*edge*float3(.55,.58,.57),bend);
  return half4(surface,ink.a)*coverage;
}
// Keep the printed crimp attached at the far corner as the foil peels back.
half4 tornSeal(float2 q, float2 size, float rip, float release, float aa) {
  float2 hinge = size*float2(.45,-.39);
  float relax = smoothstep(1.81,2.43,time);
  float2 uv = (turn(q-hinge,-release*(.32-.29*relax))+hinge)/size+.5;
  if (uv.x < -.02 || uv.x > 1.10 || uv.y < -.36 || uv.y > .14) return half4(0.);
  float x = clamp(uv.x,0.,1.);
  float tip = mix(.024,.978,rip);
  float loose = smoothstep(0.,.27,tip-x)*smoothstep(.88,1.06,time);
  float recoil = release;
  float bend = loose*(.32+.68*(1.-x))*(1.-.55*recoil);
  float sx = uv.x-.045*bend;
  float root = seam(clamp(sx,0.,1.));
  float edgeY = root-loose*(.024+.115*(1.-x))*(1.-recoil);
  float twist = 1.90*bend+release*.48+.50*recoil*(1.-x);
  float arc = .015+1.36*bend+.45*release;
  float radius = root/arc;
  float sine = sin(twist)+(edgeY-uv.y)/radius;
  if (abs(sine) >= 1.+aa/radius) return half4(0.);
  float frontAngle = asin(clamp(sine,-1.,1.));
  float reverseAngle = 3.14159-frontAngle;
  float contour = 1.-smoothstep(1.-aa/radius,1.+aa/radius,abs(sine));
  float2 cap = float2(sx,root-radius*(frontAngle-twist));
  float2 reverse = float2(sx,root-radius*(reverseAngle-twist));
  half4 lid = sealSurface(cap,frontAngle,loose,contour*(1.-smoothstep(root-aa,root+aa,cap.y)),aa);
  half4 turned = sealSurface(reverse,reverseAngle,loose,contour*(1.-smoothstep(root-aa,root+aa,reverse.y)),aa);
  return turned+lid*(1.-turned.a);
}

// A soft grain and its faint halo share the same center to avoid hard silhouettes.
float lightDust(float2 p, float density, float seed, float clock) {
  float2 grid = p*density;
  float2 cell = floor(grid);
  float3 h = fract((cell.xyx+seed)*float3(.1031,.1030,.0973));
  h += dot(h,h.yzx+33.33);
  float2 noise = fract((h.xx+h.yz)*h.zy);
  float2 delta = fract(grid)-(.18+.64*noise);
  float radius = max(density/viewport.x*.65,.014+.035*noise.y);
  float distanceSq = dot(delta,delta)/(radius*radius);
  // Outside this radius the halo contributes less than one 8-bit color step.
  if (distanceSq > 32.) return 0.;
  float focus = .65+.35*sin(1.2*clock+6.28*noise.x);
  return focus*(.82*exp(-1.8*distanceSq)+.18*exp(-.26*distanceSq));
}

float3 particleBackdrop(float2 p, float aspect, float rip, float settle, float cameraY) {
  float seed = 91.*particleSeed;
  float quiet = 1.-.82*smoothstep(.05,.34,p.y/aspect)*settle;
  float2 drift = float2(-.014*ambientTime,.033*ambientTime-.20*cameraY);
  float fine = lightDust(p+drift,8.5,17.+seed,ambientTime);
  float3 color;
  if (lightTheme > .5) {
    float paperTone = smoothstep(-.38,.32,p.y/aspect);
    float3 paper = mix(float3(.910,.941,.898),float3(.984,.991,.980),paperTone);
    color = paper-fine*float3(.20,.23,.26);
  } else {
    color = float3(16.,20.,28.)/255.+quiet*fine*float3(.35,.38,.43);
  }
  if (time >= 4.42) return color;
  float glow = smoothstep(2.72,2.98,time)*(1.-smoothstep(3.14,4.42,time));

  // The reveal sends light through suspended dust; only the illuminated area expands.
  float2 v = p-float2(0.,-.125*aspect);
  float front = length(v*float2(.95,1.12))-mix(.23,.92,smoothstep(2.76,3.64,time));
  float exposure = .15+.18*rip+.68*exp(-10.*front*front)*glow;
  float2 wisp = v+drift*1.7+float2(.035*sin(.9*time+particleSeed*6.28),.025*time);
  float motes = lightDust(wisp,12.,53.+seed,time);
  float3 dustTint = mix(float3(.90,.93,1.),float3(-.22,-.26,-.31),lightTheme);
  return color+quiet*motes*dustTint*exposure*(1.-smoothstep(3.16,4.42,time));
}
half4 main(float2 xy) {
  float t = time;
  float2 p = (xy-.5*viewport)/viewport.x;
  float aspect = viewport.y/viewport.x;
  float entryRem = 1.-clamp(t/.65,0.,1.);
  float entry = 1.-entryRem*entryRem*entryRem;
  float tension = smoothstep(.42,.88,t);
  float rip = smoothstep(.88,1.56,t);
  float release = smoothstep(1.48,1.88,t);

  float foilWidth = min(.68,.56*aspect*foilSize.x/foilSize.y);
  float foilHeight = foilWidth*foilSize.y/foilSize.x;
  float liftOut = smoothstep(1.78,2.52,t);
  float flip = smoothstep(2.74,3.40,t);
  float hero = smoothstep(2.30,3.11,t);
  float settle = smoothstep(3.18,3.62,t);
  // Follow the rising prize. The held mouth lingers at the frame edge before the final push-in.
  float follow = smoothstep(1.79,2.53,t);
  float push = smoothstep(2.80,3.40,t);
  float approach = 1.+.51*follow+.19*push;
  float packY = mix(.16+.04*(1.-entry),.45*aspect+.42*foilHeight*approach,follow)
                +push*(.19*aspect+.55*foilHeight);
  float3 col = particleBackdrop(p,aspect,rip,settle,packY-.16);

  float2 center = float2(.012*sin(3.14159*liftOut),mix(mix(.17,-.08*aspect,liftOut), (resultFrame.x-.5*viewport.y)/viewport.x,settle));

  center.x += pageOffset;

  // Render the prize first. The wrapper below occludes it until it clears the mouth.
  if (t > 1.72) {
    float packedFit = min(foilWidth*.80/cardSize.x,foilHeight*.75/cardSize.y);
    float finalFit = min(.84/cardSize.x,.58*aspect/cardSize.y);
    float2 size = cardSize*mix(packedFit,finalFit,hero);
    // Carry the hero into its inspection pose before the result controls arrive.
    size = mix(size,resultFrame.yz/viewport.x,settle);
    float2 fromCenter = p-center;
    if (abs(fromCenter.x) < .75*size.x+.25*size.y+.2 && abs(fromCenter.y) < .75*size.y+.25*size.x+.2) {
      // Lift with the back in view before turning the face toward the camera.
      float windup = smoothstep(2.23,2.90,t);
      float revealAngle = (-3.05+.42*windup)*(1.-flip);
      float angle = revealAngle+flipAngle;
      float yaw = sin(angle), facing = cos(angle);
      float bank = .064*sin(3.14159*flip);
      float2 q = turn(fromCenter,.038*(1.-hero)+bank+.043*settle);
      q = projectCard(q,tilt);

      // Project the two vertical edges, then interpolate reciprocal depth between them.
      // The photo on each side reads left to right even as the nearer edge changes sides.
      float depth = .5*size.x*yaw*sign(facing)/2.6;
      float leftScale = 1./(1.-depth), rightScale = 1./(1.+depth);
      float span = .5*size.x*abs(facing);
      float left = -span*leftScale, right = span*rightScale;
      float across = clamp((q.x-left)/max(right-left,.00001),0.,1.);
      float scale = mix(leftScale,rightScale,across);
      float2 halfSize = float2(.5*(right-left),.5*size.y*scale);
      float2 local = q-float2(.5*(left+right),0.);
      if (abs(local.x) < halfSize.x+.12 && abs(local.y) < halfSize.y+.12) {
        float2 uv = float2(across*rightScale/scale, q.y/(size.y*scale)+.5);
        float rim = .0022*abs(yaw);
        float aa = 1./viewport.x;
        float radius = min(size.x*cornerRatio,min(halfSize.x,halfSize.y));
        col *= 1.-.13*softBox(local-float2(.012,.022),halfSize,radius,.036);
        float edge = softBox(local,halfSize+float2(rim,0.),radius,aa);
        // The bevel catches light as it turns edge-on, first at one end, then the other.
        float bevelY = local.y/size.y-mix(-.48,.48,flip);
        float bevelSheen = abs(yaw)*exp(-16.*bevelY*bevelY);
        col = mix(col,float3(.48,.50,.51)+.32*bevelSheen,edge);
        float coverage = softBox(local,halfSize,radius,aa)*smoothstep(0.,aa,right-left);
        if (coverage > 0.) {
          // A narrow light source travels further across the foil than the card itself turns.
          float2 lightTilt = clamp(tilt*mix(1.,2.8,inspecting),-1.,1.);
          if (facing < 0.) {
            float3 reverse;
            if (backSize.x > 0.) {
              float backFit = min(size.x/backSize.x,size.y/backSize.y);
              float2 coord = (uv-.5)*size/backFit+.5*backSize;
              half4 photo = half4(0.);
              if (coord.x >= 0. && coord.y >= 0. && coord.x < backSize.x && coord.y < backSize.y)
                photo = backImage.eval(backOrigin+coord);
              photo = finishCard(photo,float2(1.-uv.x,uv.y),lightTilt*inspecting);
              reverse = float3(.075,.083,.085)*(1.-photo.a)+photo.rgb;
            } else {
              float printAA = min(.022,aa/max(right-left,.001)*size.x/min(size.x,size.y));
              reverse = engravedBack(uv,size,yaw+lightTilt.x,printAA);
            }
            col = mix(col,reverse,coverage);
          } else {
            half4 face = finishCard(prizeImage.eval(cardOrigin+uv*cardSize),uv,float2(.66*yaw,.10*yaw)*(1.-settle)+lightTilt);
            col = col*(1.-face.a*coverage)+face.rgb*coverage;
          }
        }
      }
    }
  }

  if (t < 3.40) {
    float2 size = float2(foilWidth,foilHeight);
    float zoom = (.88+.12*entry+.035*tension)*approach;
    float yaw = mix(-.65,.07,entry)-.11*tension+.09*release;
    float2 q = turn(p-float2(-.07*(1.-entry),packY),
                    .13*(1.-entry)-.034*tension+.05*release);
    q /= zoom;
    q.x /= cos(yaw)+q.x*sin(yaw)*.5;
    float aa = 1./(viewport.x*size.y*zoom);
    // Let the card rise out of a held wrapper. Only the soft mouth gives under tension.
    float2 uv = q/size+.5;
    float pinch = liftOut*(1.-smoothstep(.10,.78,uv.y));
    uv.x = .5+(uv.x-.5)/(1.-.12*pinch);
    uv.y += .018*pinch*sin(clamp(uv.x,0.,1.)*4.);

    // Fast path while the seal is still intact: avoid torn-seal ray intersections.
    if (t <= .88) {
      if (uv.x > -.04 && uv.x < 1.04 && uv.y > -.04 && uv.y < 1.04) {
        half4 body = foilImage.eval(uv*foilSize);
        float sweep = uv.x+.24*uv.y-mix(-.27,1.35,entry);
        float luminance = dot(body.rgb,float3(.25,.56,.19));
        float spec = exp(-96.*sweep*sweep)*(.12+.29*luminance)*(1.-tension);
        float3 wrapper = body.rgb*(.88+.12*entry)+body.a*spec;
        col = col*(1.-body.a)+wrapper;
      }
    } else {
      half4 lid = tornSeal((uv-.5)*size,size,rip,release,aa);
      // Skip texture sampling outside the wrapper.
      if (uv.x > -.18 && uv.x < 1.18 && uv.y > -.95 && uv.y < 1.08) {
        float x = clamp(uv.x,0.,1.);
        float tip = mix(.024,.978,rip);
        float freed = smoothstep(0.,.23,tip-x)*smoothstep(.88,1.06,t);
        float cut = seam(x);
        float span = smoothstep(.018,.08,x)*(1.-smoothstep(.92,.98,x));
        float belly = sin(3.14159*x)*span;
        // The rear wall recedes as the printed front bows towards the viewer.
        float opening = freed*(1.-liftOut);
        float frontDepth = opening*belly*.032;
        float backDepth = opening*belly*.032;
        float2 bodyUV = uv;
        float strain = exp(-abs(x-tip)*12.)*exp(-abs(uv.y-cut)*11.)*sin(rip*3.14159);
        bodyUV.y += .010*strain-frontDepth*exp(-max(uv.y-cut,0.)*9.);
        float bodyCut = seam(clamp(bodyUV.x,0.,1.));
        half4 body = foilImage.eval(bodyUV*foilSize)*smoothstep(-aa,aa,bodyUV.y-bodyCut);

        float crease = sin((x-tip)*62.+(uv.y-cut)*23.)*strain*.14;
        // For t > .88 entry and tension are both 1, so the entry specular sweep is 0.
        float3 wrapper = body.rgb*(1.+crease);
        // A soft shadow under the raised seal grounds it against the front wall.
        float shadowY = cut+.015*freed;
        float penumbra = .009+.018*freed;
        float shadowDistance = (uv.y-shadowY)/penumbra;
        float shadow = exp(-shadowDistance*shadowDistance)*freed*span*(1.-release);
        wrapper *= 1.-.19*shadow;

        float rearY = mix(cut,.094+.026*x,opening)-backDepth;
        // The interior exists only between the rear rim and the printed front lip.
        // Beyond the texture's bottom edge the studio must remain visible.
        float cavity = smoothstep(rearY-aa,rearY+aa,uv.y)
                       *(1.-smoothstep(bodyCut-aa,bodyCut+aa,bodyUV.y))*span*opening;
        float wall = clamp((uv.y-rearY)/max(.003,frontDepth+backDepth),0.,1.);
        float rim = 1.-smoothstep(aa,.003+aa,abs(uv.y-rearY));
        float3 inside = mix(float3(.065,.077,.080),float3(.19,.205,.20),wall);
        // Expose a moving sliver of foil just behind the tear tip.
        float alongCut = (x-tip+.09)/.14;
        float glint = exp(-alongCut*alongCut)*sin(3.14159*rip);
        col = mix(col,inside+float3(.26,.29,.30)*rim*(.42+glint),cavity);
        col = col*(1.-body.a)+wrapper;
        float lip = exp(-abs(bodyUV.y-bodyCut)*300.)*body.a;
        col += float3(.62,.65,.66)*lip*span*freed*(.18+.66*glint);
      }
      col = col*(1.-lid.a)+lid.rgb;
    }
  }
  return half4(col,1.);
}
`;
