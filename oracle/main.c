/* Independent reference driver. Coordinates on stdin are always block positions. */
#include "finders.h"
#include "util.h"
#include <inttypes.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <fcntl.h>
#include <io.h>
#include <errno.h>
#include <limits.h>

static Generator g;
static SurfaceNoise surface;
static SurfaceNoiseBeta beta_surface;
static int exact_end;
static int quart(int n) { return n / 4 - (n % 4 < 0); }
static int64_t integer(const char *s){
    char *end=NULL; errno=0;
    int64_t n=strtoimax(s,&end,10);
    if(errno || end==s || *end){fprintf(stderr,"invalid decimal input\n");exit(2);}
    return n;
}
static int parse_i32(const char *s){
    int64_t n=integer(s);
    if(n<INT_MIN || n>INT_MAX)exit(2);
    return (int)n;
}

static uint32_t pixel(int layer, int x, int y, int z) {
    if (g.mc==MC_B1_7 && g.dim==DIM_OVERWORLD) {
        int scale=layer==0 ? 1 : 4;
        Range r={scale,scale==1?x:quart(x),scale==1?z:quart(z),1,1,0,1};
        int *buf=allocCache(&g,r);
        if (!buf || genBiomeNoiseBetaScaled(&g.bnb,&beta_surface,buf,r)) exit(3);
        int id=buf[0];
        free(buf);
        return id;
    }
    if (layer == 0 && g.mc >= MC_1_15 && ((g.dim == DIM_OVERWORLD && g.mc <= MC_1_17) || (g.dim == DIM_END && exact_end))) {
        int qx,qy,qz;
        voronoiAccess3D(g.sha,x,y,z,&qx,&qy,&qz);
        return getBiomeAt(&g,4,qx,qy,qz);
    }
    if (layer == 0) return getBiomeAt(&g, 1, x, y, z);
    x = quart(x); z = quart(z); y = quart(y);
    if (layer == 1) return getBiomeAt(&g, 4, x, y, z);
    if (layer == 8) {
        float height;
        if (mapApproxHeight(&height,NULL,&g,&surface,x,z,1,1)) exit(3);
        uint32_t bits; memcpy(&bits,&height,4); return bits;
    }
    int64_t np[6];
    sampleBiomeNoise(&g.bn,np,x,y,z,NULL,0);
    const int channels[] = {NP_TEMPERATURE,NP_HUMIDITY,NP_CONTINENTALNESS,NP_EROSION,NP_DEPTH,NP_WEIRDNESS};
    return (uint32_t)np[channels[layer-2]];
}
int main(int argc, char **argv) {
    int flags = 0;
    if (argc > 1 && (!strcmp(argv[1],"--large-biomes") || !strcmp(argv[1],"LARGE_BIOMES"))) {
        flags = LARGE_BIOMES;
        argc--; argv++;
    }
    if (argc < 5) return 2;
    int mc = strcmp(argv[1],"1.21.4")==0 ? MC_1_21_WD : str2mc(argv[1]);
    if (!strcmp(argv[1],"b1.7.3")) mc=MC_B1_7;
    if (!strcmp(argv[1],"b1.8.1")) mc=MC_B1_8;
    if (!strcmp(argv[1],"1.20.1") || !strcmp(argv[1],"1.20.4")) mc=MC_1_20_6;
    const char *spring[]={"1.21.5","1.21.6","1.21.7","1.21.8","1.21.9","1.21.10","1.21.11","26.1","26.1.1","26.1.2"};
    for(size_t i=0;i<sizeof(spring)/sizeof(*spring);i++)
        if(!strcmp(argv[1],spring[i])) mc=MC_NEWEST+1;
    exact_end = mc<MC_1_18 || flags || mc==MC_NEWEST+1 || !strcmp(argv[1],"1.20.1") || !strcmp(argv[1],"1.20.4");
    if (mc<MC_B1_7 || mc>MC_NEWEST+1 || (flags && mc<MC_1_3)) return 2;
    int dim = parse_i32(argv[2]);
    if(dim < -1 || dim > 1 || (dim==DIM_END && mc<MC_1_0))return 2;
    uint64_t seed = (uint64_t)integer(argv[3]);
    setupGenerator(&g,mc,flags); applySeed(&g,dim,seed);
    if(mc==MC_B1_7 && dim==DIM_OVERWORLD) initSurfaceNoiseBeta(&beta_surface,seed);
    if(dim==DIM_END) initSurfaceNoise(&surface,dim,seed);
    if (!strcmp(argv[4],"spawn")) {
        if(dim!=DIM_OVERWORLD)return 2;
        Pos p = getSpawn(&g); printf("%d %d\n",p.x,p.z);
    } else if ((!strcmp(argv[4],"structure") || !strcmp(argv[4],"structure-variants")) && argc==11) {
        int type=parse_i32(argv[5]),stage=parse_i32(argv[6]),x=parse_i32(argv[7]),z=parse_i32(argv[8]),ex=parse_i32(argv[9]),ez=parse_i32(argv[10]);
        if(stage<0||stage>2||x < -30000000||z < -30000000||ex>30000000||ez>30000000||x>=ex||z>=ez)return 2;
        StructureConfig cfg;
        if(type==-1) {
            if(mc<MC_B1_8 || dim!=DIM_OVERWORLD)return 2;
            StrongholdIter sh; initFirstStronghold(&sh,mc,seed);
            for(int n=0;n<(mc<MC_1_9 ? 3 : 128);n++) {
                nextStronghold(&sh,&g);
                if(sh.pos.x>=x && sh.pos.x<ex && sh.pos.z>=z && sh.pos.z<ez) printf("%d %d\n",sh.pos.x,sh.pos.z);
            }
            return 0;
        }
        if (!getStructureConfig(type,mc,&cfg)) return 2;
        int span=16*cfg.regionSize;
        for(int rz=z/span-1;rz<=ez/span+1;rz++) for(int rx=x/span-1;rx<=ex/span+1;rx++){
            Pos p;
            if (!getStructurePos(type,mc,seed,rx,rz,&p) || p.x<x || p.z<z || p.x>=ex || p.z>=ez) continue;
            if(stage>=1 && !isViableStructurePos(type,&g,p.x,p.z,0)) {
                if(mc!=MC_NEWEST+1 || type!=Mansion || getBiomeAt(&g,4,quart(p.x+7),79,quart(p.z+7))!=pale_garden) continue;
            }
            if(stage==2 && !(type==End_City ? isViableEndCityTerrain(&g,&surface,p.x,p.z) : isViableStructureTerrain(type,&g,p.x,p.z))) continue;
            if (!strcmp(argv[4],"structure-variants")) {
                const char *variant = "-";
                if (type == End_City) {
                    Piece list[END_CITY_PIECES_MAX];
                    int n = getEndCityPieces(list, seed, p.x >> 4, p.z >> 4);
                    for (int i = 0; i < n; i++)
                        if (list[i].type == END_SHIP) variant = "ship";
                } else if (type == Igloo || type == Ruined_Portal || type == Ruined_Portal_N) {
                    StructureVariant sv;
                    int biome = (type == Ruined_Portal) ? getBiomeAt(&g,4,(p.x+8)>>2,319>>2,(p.z+8)>>2) : nether_wastes;
                    if (!getVariant(&sv,type,mc,seed,p.x,p.z,biome)) return 3;
                    if (sv.basement) variant = "basement";
                    if (sv.giant) variant = "giant";
                }
                printf("%d %d %s\n",p.x,p.z,variant);
            } else {
                printf("%d %d\n",p.x,p.z);
            }
        }
    } else if (!strcmp(argv[4],"grid") && argc==10) {
        int l=parse_i32(argv[5]),y=parse_i32(argv[7]),s=parse_i32(argv[9]);
        int64_t x=integer(argv[6]),z=integer(argv[8]);
        if(l<0||l>8||(mc<MC_1_18 && l>1)||(dim!=0 && l>1 && !(dim==DIM_END&&l==8))||s<1||s>131072)return 2;
        /* Clamp only origins which cannot produce an in-domain pixel, keeping
           i*stride additions well inside int64 even for extreme tile inputs. */
        if(x>30000000)x=30000000;
        if(z>30000000)z=30000000;
        _setmode(_fileno(stdout),_O_BINARY);
        for(int j=0;j<256;j++) for(int i=0;i<256;i++){
            int64_t bx=(int64_t)x+i*(int64_t)s,bz=(int64_t)z+j*(int64_t)s;
            uint32_t v=0;
            if(bx>=-30000000 && bx<30000000 && bz>=-30000000 && bz<30000000) v=pixel(l,bx,y,bz);
            fwrite(&v,l<=1?2:4,1,stdout);
        }
    } else if (!strcmp(argv[4],"points")) {
        int x,y,z;
        while(scanf("%d %d %d",&x,&y,&z)==3){
            printf("%d %d", (int)pixel(0,x,y,z),(int)pixel(1,x,y,z));
            if(mc>=MC_1_18 && dim==0) for(int l=2;l<=8;l++) printf(" %"PRId32,(int32_t)pixel(l,x,y,z));
            if(mc>=MC_1_18 && dim==DIM_END) printf(" %"PRId32,(int32_t)pixel(8,x,y,z));
            putchar('\n');
        }
    } else return 2;
    return 0;
}
