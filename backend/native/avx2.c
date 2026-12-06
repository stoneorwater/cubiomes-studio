/* Four independent climate samples. Operation order follows the pinned noise.c.
   Compile this translation unit only with -mavx2 and contraction disabled. */
#include "biomenoise.h"
#include <immintrin.h>
#include <math.h>
#include <string.h>
#include <limits.h>
extern float getSpline(const Spline *sp, const float *vals);

typedef __m256d V;
static inline V fade(V x){return x*x*x*(x*(x*6.0-15.0)+10.0);}
static inline V mix(V t,V a,V b){return a+t*(b-a);}
static inline V grad4(const int *hash,V x,V y,V z){
    __m256i h=_mm256_cvtepi32_epi64(_mm_loadu_si128((const __m128i*)hash));
    h=_mm256_and_si256(h,_mm256_set1_epi64x(15));
    V low8=_mm256_castsi256_pd(_mm256_cmpgt_epi64(_mm256_set1_epi64x(8),h));
    V low4=_mm256_castsi256_pd(_mm256_cmpgt_epi64(_mm256_set1_epi64x(4),h));
    V special=_mm256_castsi256_pd(_mm256_cmpeq_epi64(_mm256_and_si256(h,_mm256_set1_epi64x(13)),_mm256_set1_epi64x(12)));
    V u=_mm256_blendv_pd(y,x,low8);
    V v=_mm256_blendv_pd(_mm256_blendv_pd(z,x,special),y,low4);
    u=_mm256_xor_pd(u,_mm256_castsi256_pd(_mm256_slli_epi64(h,63)));
    v=_mm256_xor_pd(v,_mm256_castsi256_pd(_mm256_slli_epi64(_mm256_srli_epi64(h,1),63)));
    return u+v;
}
/* Internal vector calls use registers. Windows x64 passes __m256d by
   reference and its ordinary stack alignment is only 16 bytes. */
static __attribute__((sysv_abi)) V perlin4(const PerlinNoise *p,V x,V y,V z){
    x+=p->a; y+=p->b; z+=p->c;
    V ix=_mm256_floor_pd(x),iy=_mm256_floor_pd(y),iz=_mm256_floor_pd(z);
    x-=ix;y-=iy;z-=iz;
    int hashes[8][4];
    V tx=fade(x),ty=fade(y),tz=fade(z);
    for(int lane=0;lane<4;lane++){
        const unsigned char *d=p->d;
        for(int dx=0;dx<2;dx++){
            int a=d[((int)ix[lane]+dx)&255];
            for(int dy=0;dy<2;dy++){
                int b=d[(a+(int)iy[lane]+dy)&255];
                int c=(b+(int)iz[lane])&255;
                hashes[dx+dy*2][lane]=d[c];
                hashes[dx+dy*2+4][lane]=d[c+1];
            }
        }
    }
    V g[8];
    for(int i=0;i<8;i++)
        g[i]=grad4(hashes[i],x-(i&1),y-((i>>1)&1),z-(i>>2));
    return mix(tz,mix(ty,mix(tx,g[0],g[1]),mix(tx,g[2],g[3])),
                  mix(ty,mix(tx,g[4],g[5]),mix(tx,g[6],g[7])));
}
static __attribute__((sysv_abi)) V octave4(const OctaveNoise *o,V x,V y,V z){
    V sum=_mm256_setzero_pd();
    for(int i=0;i<o->octcnt;i++){
        const PerlinNoise *p=o->octaves+i;
        double f=p->lacunarity;
        sum+=p->amplitude*perlin4(p,x*f,y*f,z*f);
    }
    return sum;
}
static __attribute__((sysv_abi)) V noise4(const DoublePerlinNoise *p,V x,V y,V z){
    double f=337.0/331.0;
    return p->amplitude*(octave4(&p->octA,x,y,z)+octave4(&p->octB,x*f,y*f,z*f));
}
void climate4(const BiomeNoise *bn,int layer,const int *xs,const int *ys,const int *zs,int32_t *out){
    V x=_mm256_cvtepi32_pd(_mm_loadu_si128((const __m128i*)xs));
    V z=_mm256_cvtepi32_pd(_mm_loadu_si128((const __m128i*)zs));
    V zero=_mm256_setzero_pd();
    V px=x+4.0*noise4(bn->climate+NP_SHIFT,x,zero,z);
    V pz=z+4.0*noise4(bn->climate+NP_SHIFT,z,x,zero);
    int full=layer<=1, depth=full||layer==2+NP_DEPTH||layer==8;
    float values[6][4]={{0}};
    for(int channel=0;channel<6;channel++){
        if(channel==NP_DEPTH)continue;
        if(!full && channel!=layer-2 && !(depth && (channel==NP_EROSION||channel==NP_WEIRDNESS||channel==NP_CONTINENTALNESS)))continue;
        V v=noise4(bn->climate+channel,px,zero,pz);
        _mm_storeu_ps(values[channel],_mm256_cvtpd_ps(v));
    }
    for(int i=0;i<4;i++){
        if(depth){
            float w=values[NP_WEIRDNESS][i];
            float params[]={values[NP_CONTINENTALNESS][i],values[NP_EROSION][i],-3.0F*(fabsf(fabsf(w)-0.6666667F)-0.33333334F),w};
            double offset=getSpline(bn->sp,params)+0.015F;
            values[NP_DEPTH][i]=1.0-((layer==8?0:ys[i])*4)/128.0-83.0/160.0+offset;
        }
        int64_t np[6];
        for(int c=0;c<6;c++)np[c]=(int64_t)(10000.0F*values[c][i]);
        if(full)out[i]=climateToBiome(bn->mc,(const uint64_t*)np,NULL);
        else if(layer==8){float h=np[NP_DEPTH]/76.0;memcpy(out+i,&h,4);}
        else {if(np[layer-2]<INT32_MIN||np[layer-2]>INT32_MAX)abort();out[i]=(int32_t)np[layer-2];}
    }
}
