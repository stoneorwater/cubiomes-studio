package probe;
import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import static probe.VanillaProbe.*;

/** Run a release's Overworld, Nether and End biome sources at the same coordinates. */
public final class DimensionProbe {
    public static void main(String[] args) throws Exception {
        try(var in=Files.newInputStream(Path.of(args[0]))){names.load(in);}
        method("Constants","tryDetectVersion").invoke(null);
        method("Bootstrap","bootStrap").invoke(null);
        Object provider;
        try { provider=method("Vanilla","createLookup").invoke(null); }
        catch(NoSuchMethodException e) { provider=method("Vanilla","createWorldLookup").invoke(null); }
        var noises=registry(provider,"NOISE");
        boolean resolver=args[3].equals("resolver");
        try(var output=Files.newBufferedWriter(Path.of(args[2]))) {
            for(String dim:new String[]{"OVERWORLD","NETHER","END"}) {
                var settings=method("Holder","value").invoke(holder(registry(provider,"NOISE_SETTINGS"),"Settings",dim));
                Object source=dim.equals("END")
                    ? method("End","create","Getter").invoke(null,registry(provider,"BIOME"))
                    : method("MultiNoise","createFromPreset","Holder").invoke(null,
                        holder(registry(provider,"MULTI_NOISE_BIOME_SOURCE_PARAMETER_LIST"),"Presets",dim));
                long cached=0;
                Object sampler=null,manager=null,activeResolver=null;
                Method lookup=resolver ? method("Resolver","getNoiseBiome","int","int","int")
                    : method("Source","getNoiseBiome","int","int","int","Sampler");
                for(String line:Files.readAllLines(Path.of(args[1]))) {
                    var c=line.split(" ");
                    long seed=Long.parseLong(c[0]);
                    int x=Integer.parseInt(c[1]),y=Integer.parseInt(c[2]),z=Integer.parseInt(c[3]);
                    if(manager==null || cached!=seed) {
                        long hash=(long)method("Manager","obfuscateSeed","long").invoke(null,seed);
                        if(resolver) {
                            var state=method("RandomState","create","Getter","long","Settings").invoke(null,noises,seed,settings);
                            activeResolver=method("Source","createUncachedResolver","RandomState").invoke(source,state);
                            manager=type("Manager").getConstructor(types("Resolver","long")).newInstance(activeResolver,hash);
                        } else {
                            var state=method("RandomState","create","Settings","Getter","long").invoke(null,settings,noises,seed);
                            sampler=method("RandomState","sampler").invoke(state);
                            final Object active=sampler;
                            var proxy=Proxy.newProxyInstance(DimensionProbe.class.getClassLoader(),types("NoiseSource"),
                                (obj,m,a)->lookup.invoke(source,a[0],a[1],a[2],active));
                            manager=type("Manager").getConstructor(types("NoiseSource","long")).newInstance(proxy,hash);
                        }
                        cached=seed;
                    }
                    var pos=type("Pos").getConstructor(int.class,int.class,int.class).newInstance(x,y,z);
                    Object block=method("Manager","getBiome","Pos").invoke(manager,pos);
                    Object quart=resolver ? lookup.invoke(activeResolver,x>>2,y>>2,z>>2) : lookup.invoke(source,x>>2,y>>2,z>>2,sampler);
                    output.write(dim+" "+key(block)+" "+key(quart));output.newLine();
                }
            }
        }
    }
}
