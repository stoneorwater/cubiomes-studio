#include "finders.h"
#include "util.h"
#include <stdlib.h>
#include <string.h>
#include <limits.h>

/* One heap-stable generator per execution context. */
typedef struct {
    Generator g;
    SurfaceNoise sn;
    int surface_ready;
    DoublePerlinNoise ore[3];
    PerlinNoise ore_octaves[3][2];
    int ore_ready;
    SurfaceNoiseBeta *beta_surface;
    int *beta_point;
    int quart_access;
} Engine;
static _Thread_local const void *stop_token;
extern int search_stopped(const void *);
void engine_set_stop(const void *token) { stop_token = token; }
int engine_stopped(void) { return stop_token && search_stopped(stop_token); }
void engine_reseed(Engine *e,int dim,uint64_t seed) {
    e->surface_ready=0;
    e->ore_ready=0;
    applySeed(&e->g,dim,seed);
    if(e->beta_surface) initSurfaceNoiseBeta(e->beta_surface,seed);
}
void *engine_new(int mc,int dim,uint64_t seed,int large,int exact_end) {
    Engine *e=calloc(1,sizeof(*e));
    if(e){
        setupGenerator(&e->g,mc,large ? LARGE_BIOMES : 0);
        e->quart_access = mc >= MC_1_15 && ((dim==DIM_OVERWORLD && mc<=MC_1_17) || (dim==DIM_END && exact_end));
        if(mc==MC_B1_7 && dim==DIM_OVERWORLD){
            e->beta_surface=malloc(sizeof(*e->beta_surface));
            e->beta_point=allocCache(&e->g,(Range){4,0,0,1,1,0,1});
            if(!e->beta_surface || !e->beta_point){
                free(e->beta_surface); free(e->beta_point); free(e); return NULL;
            }
        }
        engine_reseed(e,dim,seed);
    }
    return e;
}
void engine_free(Engine *e){free(e->beta_surface);free(e->beta_point);free(e);}
int engine_version(const char *v){return !strcmp(v,"1.21 Spring") ? MC_NEWEST+1 : str2mc(v);}
const char *engine_biome(int mc,int id,uint32_t *rgb){
    if(!biomeExists(mc,id) && !(mc==MC_B1_7 && id==nether_wastes)) return NULL;
    unsigned char colors[256][3]={0}; initBiomeColors(colors);
    *rgb=(colors[id][0]<<16)|(colors[id][1]<<8)|colors[id][2]; return biome2str(mc,id);
}
int engine_span(int mc,int type){StructureConfig c;return getStructureConfig(type,mc,&c)?16*c.regionSize:0;}
int engine_extent(int mc,int type){
    StructureConfig c;
    return getStructureConfig(type,mc,&c) ? 16*(c.chunkRange-1) : 0;
}
int engine_candidate(int mc,int type,uint64_t seed,int rx,int rz,Pos *p){return getStructurePos(type,mc,seed,rx,rz,p);}
int engine_candidate48(int mc,int type,uint64_t seed,int rx,int rz,Pos *p){
    if(type!=Treasure) return getStructurePos(type,mc,seed,rx,rz,p);
    StructureConfig sc;
    if(!getStructureConfig(type,mc,&sc))return 0;
    uint64_t rng=seed+rx*341873128712ULL+rz*132897987541ULL+sc.salt;
    setSeed(&rng,rng);
    p->x=rx*16+9;
    p->z=rz*16+9;
    // nextFloat is exactly next(24)/2^24. The strict 1% cutoff has
    // no rounding ambiguity because 2^24 is not divisible by 100.
    return (uint32_t)next(&rng,24)*100U < (1U<<24);
}
int engine_biome_at(const Generator *g,int scale,int x,int y,int z){
    // getMinCacheSize for a modern single point is at most 1 + 3^3 ints.
    // Use the same genBiomes path as getBiomeAt, with a stack output cache.
    if(g->mc < MC_1_18) return getBiomeAt(g,scale,x,y,z);
    Range r={scale,x,z,1,1,y,1};
    int cache[28]={0};
    return genBiomes(g,cache,r) ? none : cache[0];
}
int engine_viable(Engine *e,int type,int stage,Pos p){
    if(!isViableStructurePos(type,&e->g,p.x,p.z,0))return 0;
    if(stage==1)return 1;
    if(type!=End_City)return isViableStructureTerrain(type,&e->g,p.x,p.z);
    if(!e->surface_ready){initSurfaceNoise(&e->sn,DIM_END,e->g.seed);e->surface_ready=1;}
    return isViableEndCityTerrain(&e->g,&e->sn,p.x,p.z);
}

int engine_has_ship(uint64_t seed, Pos p) {
    Piece pieces[END_CITY_PIECES_MAX];
    int count = getEndCityPieces(pieces, seed, p.x >> 4, p.z >> 4);
    for (int i = 0; i < count; i++)
        if (pieces[i].type == END_SHIP) return 1;
    return 0;
}

int engine_has_variant(int mc, int type, uint64_t seed, Pos p, int biome) {
    StructureVariant sv;
    if (!getVariant(&sv, type, mc, seed, p.x, p.z, biome)) return 0;
    return type == Igloo ? sv.basement : sv.giant;
}

static void init_ore(Engine *e) {
    // Big-endian MD5 halves of minecraft:ore_veininess, ore_vein_a, ore_vein_b.
    static const uint64_t salts[3][2] = {
        {0x6b86c7820a307171ULL, 0xd87fb0fefd9c1624ULL},
        {0x4cd8d69b9a841649ULL, 0xcdd63f17bfe8f5edULL},
        {0x6b26220b31f7c6c9ULL, 0xae077edebf6aaec1ULL}
    };
    static const double amplitude[] = {1.0};
    Xoroshiro root;
    xSetSeed(&root, e->g.seed);
    uint64_t lo = xNextLong(&root);
    uint64_t hi = xNextLong(&root);
    for (int i = 0; i < 3; i++) {
        Xoroshiro named = {lo ^ salts[i][0], hi ^ salts[i][1]};
        xDoublePerlinInit(&e->ore[i], &named, e->ore_octaves[i], amplitude,
                          i == 0 ? -8 : -7, 1, -1);
    }
    e->ore_ready = 1;
}

// One strongest qualifying sample per world-aligned 32x32 cell and metal.
// Points lie on vanilla's 4x8x4 noise lattice, where interpolation is exact.
int engine_vein_peak(Engine *e, int copper, int rx, int rz, Pos *p, int *height) {
    if (!e->ore_ready) init_ore(e);
    int bottom = copper ? 0 : -60;
    int top = copper ? 50 : -8;
    double best = -1;
    for (int dx = 8; dx < 32; dx += 16) {
        int x = rx * 32 + dx;
        for (int dz = 8; dz < 32; dz += 16) {
            int z = rz * 32 + dz;
            for (int y = copper ? 0 : -56; y <= top; y += 8) {
                double toggle = sampleDoublePerlin(&e->ore[0], x*1.5, y*1.5, z*1.5);
                double strength = copper ? toggle : -toggle;
                // OreVeinifier's clamped 20-block edge falloff and ridge gates.
                double edge = fmin(y - bottom, top - y);
                strength += fmin(edge / 20.0, 1.0) * 0.2 - 0.2;
                if (strength < 0.4f || strength <= best) continue;
                if (fabs(sampleDoublePerlin(&e->ore[1], x*4., y*4., z*4.)) >= 0.08f ||
                    fabs(sampleDoublePerlin(&e->ore[2], x*4., y*4., z*4.)) >= 0.08f) continue;
                best = strength;
                *p = (Pos){x, z};
                *height = y;
            }
        }
    }
    return best >= 0;
}
Pos engine_spawn(Engine *e){return getSpawn(&e->g);}
int engine_rings(Engine *e,Pos *out,int x0,int z0,int x1,int z1){
    StrongholdIter sh;initFirstStronghold(&sh,e->g.mc,e->g.seed);
    int n=0;
    for(int i=0;i<(e->g.mc < MC_1_9 ? 3 : 128);i++){
        if(engine_stopped())break;
        /* On 1.19.3+ biome relocation cannot change the ring RNG. */
        Pos p=sh.nextapprox;
        int near=p.x>=x0-144 && p.x<x1+144 && p.z>=z0-144 && p.z<z1+144;
        nextStronghold(&sh,(near||e->g.mc<=MC_1_19_2)?&e->g:NULL);
        if(near && sh.pos.x>=x0 && sh.pos.x<x1 && sh.pos.z>=z0 && sh.pos.z<z1) out[n++]=sh.pos;
    }
    return n;
}
static int32_t scalar(Engine *e,int layer,int x,int y,int z){
    if(e->beta_surface){
        Range r=layer==0 ? (Range){1,x,z,1,1,0,1} : (Range){4,x>>2,z>>2,1,1,0,1};
        genBiomeNoiseBetaScaled(&e->g.bnb,e->beta_surface,e->beta_point,r);
        return e->beta_point[0];
    }
    // The LayerStack's final Voronoi layer is a fixed plane. From 1.15 the
    // block accessor selects an underlying quart using the actual block Y.
    if(layer==0 && e->quart_access){
        voronoiAccess3D(e->g.sha,x,y,z,&x,&y,&z);
        return getBiomeAt(&e->g,4,x,y,z);
    }
    if(layer==0)return engine_biome_at(&e->g,1,x,y,z);
    x>>=2;y>>=2;z>>=2;
    if(layer==1)return engine_biome_at(&e->g,4,x,y,z);
    if(layer==8 && e->g.dim==DIM_END){
        if(!e->surface_ready){initSurfaceNoise(&e->sn,DIM_END,e->g.seed);e->surface_ready=1;}
        float h;int32_t bits;
        if(mapApproxHeight(&h,NULL,&e->g,&e->sn,x,z,1,1))abort();
        memcpy(&bits,&h,4);return bits;
    }
    int64_t np[6];
    sampleBiomeNoise(&e->g.bn,np,x,layer==8?0:y,z,NULL,SAMPLE_NO_BIOME);
    if(layer==8){float h=(float)(np[NP_DEPTH]/76.0);int32_t bits;memcpy(&bits,&h,4);return bits;}
    if(np[layer-2]<INT32_MIN || np[layer-2]>INT32_MAX) abort();
    return (int32_t)np[layer-2];
}
void climate4(const BiomeNoise *,int,const int *,const int *,const int *,int32_t *);
/* Inputs have already been checked against the published world domain. */
void engine_batch(Engine *e,int layer,const int *x,const int *y,const int *z,int n,int avx,int32_t *out){
    int i=0;
    if(avx && e->g.dim==DIM_OVERWORLD && e->g.mc>=MC_1_18){
        for(;i+4<=n;i+=4){
            int qx[4],qy[4],qz[4];
            for(int k=0;k<4;k++){
                if(layer==0) voronoiAccess3D(e->g.sha,x[i+k],y[i+k],z[i+k],qx+k,qy+k,qz+k);
                else {qx[k]=x[i+k]>>2;qy[k]=y[i+k]>>2;qz[k]=z[i+k]>>2;}
            }
            climate4(&e->g.bn,layer,qx,qy,qz,out+i);
        }
    }
    for(;i<n;i++)out[i]=scalar(e,layer,x[i],y[i],z[i]);
}
int engine_biome_rect(Engine *e,int scale,int x,int y,int z,int sx,int sz,int32_t *out){
    Range r={scale,x,z,sx,sz,y,1};
    int voronoi = scale==1 && e->quart_access;
    Range src = voronoi ? getVoronoiSrcRange(r) : r;
    src.sy = 1;
    int *cache=allocCache(&e->g,src);
    if(!cache)return 1;
    int err=genBiomes(&e->g,cache,src);
    if(!err && voronoi){
        for(int j=0;j<sz;j++) for(int i=0;i<sx;i++){
            int qx,qz;
            voronoiAccess3D(e->g.sha,x+i,y,z+j,&qx,NULL,&qz);
            out[j*sx+i]=cache[(qz-src.z)*src.sx+qx-src.x];
        }
    }else if(!err)memcpy(out,cache,(size_t)sx*sz*sizeof(*out));
    free(cache);return err;
}
