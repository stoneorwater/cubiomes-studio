package probe;
import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;

// Names are resolved from Mojang's official mappings for the exact jar. This
// program calls the release's own registries, sampler, biome manager and base
// height implementation. It creates no save, user session, or listening socket.
public final class VanillaProbe {
    static Properties names = new Properties();
    static Class<?> type(String key) throws Exception {
        return switch (key) {
            case "int" -> int.class;
            case "long" -> long.class;
            default -> Class.forName(names.getProperty(key));
        };
    }
    static Class<?>[] types(String...keys) throws Exception {
        Class<?>[] out=new Class<?>[keys.length];
        for(int i=0;i<keys.length;i++) out[i]=type(keys[i]);
        return out;
    }
    static Method method(String owner,String name,String... args) throws Exception {
        return type(owner).getMethod(names.getProperty(owner+"."+name,name),types(args));
    }
    static Object field(String owner,String name) throws Exception {
        return type(owner).getField(names.getProperty(owner+"."+name,name)).get(null);
    }
    static Object registry(Object provider,String which) throws Exception {
        return ((Optional<?>)method("Provider","lookup","Key").invoke(provider,field("Registries",which))).orElseThrow();
    }
    static Object holder(Object registry,String owner,String name) throws Exception {
        return method("Getter","getOrThrow","Key").invoke(registry,field(owner,name));
    }
    static String key(Object h) throws Exception {
        Object k=((Optional<?>)method("Holder","unwrapKey").invoke(h)).orElseThrow();
        return method("Key","location").invoke(k).toString();
    }
    // Independent ore reference at interpolation vertices, using Mojang's own router.
    static void veinSamples(Object settings, Object noises, String outputFile) throws Exception {
        var point = type("SinglePoint").getConstructor(int.class, int.class, int.class);
        var compute = method("Density", "compute", "Context");
        try (var out = Files.newBufferedWriter(Path.of(outputFile))) {
            for (long seed : new long[]{1, Long.MIN_VALUE, 0, 1L << 48}) {
                var state = method("RandomState","create","Settings","Getter","long")
                    .invoke(null, method("Holder","value").invoke(settings), noises, seed);
                var router = method("RandomState","router").invoke(state);
                var toggle = method("Router","veinToggle").invoke(router);
                var ridged = method("Router","veinRidged").invoke(router);
                for (int x = -120; x < 128; x += 16)
                    for (int z = -120; z < 128; z += 16)
                        for (int y = -56; y <= 48; y += 8) {
                            var p = point.newInstance(x, y, z);
                            out.write(seed+" "+x+" "+y+" "+z+" "+compute.invoke(toggle,p)+" "+compute.invoke(ridged,p));
                            out.newLine();
                        }
            }
        }
    }
    public static void main(String[] args) throws Exception {
        try(var in=Files.newInputStream(Path.of(args[0]))){names.load(in);}
        method("Constants","tryDetectVersion").invoke(null);
        method("Bootstrap","bootStrap").invoke(null);
        Object provider;
        try {provider=method("Vanilla","createLookup").invoke(null);}
        catch(NoSuchMethodException e){provider=method("Vanilla","createWorldLookup").invoke(null);}
        Object settings=holder(registry(provider,"NOISE_SETTINGS"),"Settings","OVERWORLD");
        Object noises=registry(provider,"NOISE");
        boolean biomeOnly=args.length==4 && args[3].equals("--biomes");
        if (args.length == 4 && !biomeOnly) veinSamples(settings, noises, args[3]);
        Object biomePreset=holder(registry(provider,"MULTI_NOISE_BIOME_SOURCE_PARAMETER_LIST"),"Presets","OVERWORLD");
        Object source=method("MultiNoise","createFromPreset","Holder").invoke(null,biomePreset);
        Object generator=biomeOnly?null:type("Generator").getConstructor(types("Source","Holder")).newInstance(source,settings);
        Object heightAccess=biomeOnly?null:method("Height","create","int","int").invoke(null,-64,384);
        Object surface=biomeOnly?null:field("HeightType","WORLD_SURFACE_WG");
        Method biome=method("Source","getNoiseBiome","int","int","int","Sampler");
        Method height=biomeOnly?null:method("Generator","getBaseHeight","int","int","HeightType","Height","RandomState");
        Method sample=method("Sampler","sample","int","int","int");
        long cached=0;Object sampler=null,state=null,manager=null;
        try(var output=Files.newBufferedWriter(Path.of(args[2]))) {
            for(String line:Files.readAllLines(Path.of(args[1]))) {
                String[] columns=line.split(" ");
                long seed=Long.parseLong(columns[0]);
                int x=Integer.parseInt(columns[1]),y=Integer.parseInt(columns[2]),z=Integer.parseInt(columns[3]);
                if(sampler==null||seed!=cached) {
                    state=method("RandomState","create","Settings","Getter","long").invoke(null,method("Holder","value").invoke(settings),noises,seed);
                    sampler=method("RandomState","sampler").invoke(state);
                    final Object active=sampler;
                    var sourceProxy=Proxy.newProxyInstance(VanillaProbe.class.getClassLoader(),types("NoiseSource"),
                        (proxy,call,a)->biome.invoke(source,a[0],a[1],a[2],active));
                    long scrambled=(long)method("Manager","obfuscateSeed","long").invoke(null,seed);
                    manager=type("Manager").getConstructor(types("NoiseSource","long")).newInstance(sourceProxy,scrambled);
                    cached=seed;
                }
                Object block=type("Pos").getConstructor(int.class,int.class,int.class).newInstance(x,y,z);
                int qx=Math.floorDiv(x,4),qy=Math.floorDiv(y,4),qz=Math.floorDiv(z,4);
                Object q=biome.invoke(source,qx,qy,qz,sampler);
                Object b=method("Manager","getBiome","Pos").invoke(manager,block);
                Object climate=sample.invoke(sampler,qx,qy,qz);
                StringBuilder row=new StringBuilder(key(b)+" "+key(q));
                for(String c:List.of("temperature","humidity","continentalness","erosion","depth","weirdness"))
                    row.append(" ").append(method("Target",c).invoke(climate));
                if(!biomeOnly) row.append(" ").append(height.invoke(generator,x,z,surface,heightAccess,state));
                output.write(row.toString());output.newLine();
            }
        }
    }
}
