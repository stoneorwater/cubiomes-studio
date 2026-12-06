use sha2::{Digest, Sha256};
use std::{
    fmt::Write,
    fs,
    path::{Path, PathBuf},
    process::Command,
};

fn embed(files: &mut String, root: &Path, dir: &Path, profiles: bool) {
    let mut paths = fs::read_dir(dir)
        .unwrap_or_else(|e| panic!("{}: {e}", dir.display()))
        .map(|entry| entry.unwrap().path())
        .collect::<Vec<_>>();
    paths.sort();
    for path in paths {
        if path.is_dir() {
            if !profiles {
                embed(files, root, &path, false);
            }
        } else if !profiles || path.extension().is_some_and(|ext| ext == "json") {
            let name = path
                .strip_prefix(root)
                .unwrap()
                .to_str()
                .unwrap()
                .replace('\\', "/");
            let source = fs::canonicalize(&path).unwrap();
            writeln!(files, "({name:?}, include_bytes!({source:?})),").unwrap();
        }
    }
}

fn desktop_assets(out: &Path) {
    let mut files = String::new();
    for (dir, name, profiles) in [
        ("../frontend/dist", "FRONTEND", false),
        ("../profiles", "PROFILES", true),
    ] {
        println!("cargo:rerun-if-changed={dir}");
        writeln!(files, "pub const {name}: &[(&str, &[u8])] = &[").unwrap();
        embed(&mut files, Path::new(dir), Path::new(dir), profiles);
        files.push_str("];\n");
    }
    assert!(
        Path::new("../frontend/dist/index.html").is_file(),
        "Build frontend/dist first"
    );
    fs::write(out.join("assets.rs"), files).unwrap();
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        println!("cargo:rerun-if-changed=resources");
        let object = out.join("studio-res.o");
        let status = Command::new("windres")
            .current_dir("resources")
            .args(["-i", "studio.rc", "-O", "coff", "-o"])
            .arg(&object)
            .status()
            .expect("windres is required by the Windows GNU build");
        assert!(status.success(), "Failed to compile the desktop icon");
        println!(
            "cargo:rustc-link-arg-bin=CubiomesStudio={}",
            object.display()
        );
    }
}

fn hash_sources(path: &Path, hash: &mut Sha256) {
    let mut files = fs::read_dir(path)
        .unwrap()
        .map(|e| e.unwrap().path())
        .collect::<Vec<_>>();
    files.sort();
    for p in files {
        if p.is_dir() {
            hash_sources(&p, hash)
        } else {
            hash.update(p.to_string_lossy().replace('\\', "/"));
            hash.update(fs::read(p).unwrap());
        }
    }
}
fn main() {
    desktop_assets(&PathBuf::from(std::env::var_os("OUT_DIR").unwrap()));
    let source = Path::new("../vendor/cubiomes");
    let mut files = [source.to_owned(), source.join("tables")]
        .into_iter()
        .flat_map(|dir| fs::read_dir(dir).unwrap().map(|e| e.unwrap().path()))
        .filter(|p| matches!(p.extension().and_then(|s| s.to_str()), Some("c" | "h")))
        .map(|p| {
            (
                p.strip_prefix(source)
                    .unwrap()
                    .to_string_lossy()
                    .replace('\\', "/"),
                p,
            )
        })
        .collect::<Vec<_>>();
    files.sort_by(|a, b| a.0.cmp(&b.0));
    let mut native_hash = Sha256::new();
    for (name, p) in files {
        native_hash.update(name);
        native_hash.update([0]);
        native_hash.update(fs::read_to_string(p).unwrap().replace("\r\n", "\n"));
        native_hash.update([0]);
    }
    assert_eq!(
        hex::encode(native_hash.finalize()),
        "6619a4ea8d483893e59c15a33edd9e31f8f10786871a75863644dd5b920a6c37",
        "pinned cubiomes source or table changed"
    );
    println!("cargo:rerun-if-changed=../vendor/cubiomes");
    println!("cargo:rerun-if-changed=src");
    println!("cargo:rerun-if-changed=native");
    println!("cargo:rerun-if-changed=Cargo.lock");
    println!("cargo:rerun-if-changed=../fixtures/version-audit.json");
    let mut hash = Sha256::new();
    hash_sources(Path::new("src"), &mut hash);
    hash_sources(Path::new("native"), &mut hash);
    for file in [
        "build.rs",
        "Cargo.lock",
        "Cargo.toml",
        "../fixtures/version-audit.json",
    ] {
        hash.update(fs::read(file).unwrap());
    }
    println!(
        "cargo:rustc-env=ENGINE_BUILD=1.1.0-{}",
        &hex::encode(hash.finalize())[..16]
    );
    let mut scalar = cc::Build::new();
    scalar
        .include(source)
        .flag("-std=gnu11")
        .flag("-fwrapv")
        .flag("-ffp-contract=off")
        .flag("-fno-tree-vectorize")
        .warnings(false);
    for name in ["biomes", "layers", "noise", "generator", "util"] {
        scalar.file(source.join(format!("{name}.c")));
    }
    let out = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap());
    let noise = fs::read_to_string(source.join("biomenoise.c")).unwrap();
    let lookup = "return (bt->nodes[idx] >> 48) & 0xFF;";
    assert_eq!(noise.matches(lookup).count(), 1);
    fs::write(out.join("biomenoise.c"), noise.replace(lookup,
        "if (mc == MC_NEWEST+1 && spring_pale_leaf(idx)) return pale_garden;\n    return (bt->nodes[idx] >> 48) & 0xFF;")
        .replacen("#include \"biomenoise.h\"", "#include \"biomenoise.h\"\n#include \"spring.h\"", 1)).unwrap();
    scalar.include("native").file(out.join("biomenoise.c"));
    // Keep the pinned oracle sources pristine. Insert cooperative returns only
    // at iteration boundaries where the modern finder owns no heap allocation.
    let mut finders = fs::read_to_string(source.join("finders.c"))
        .unwrap()
        .replace("\r\n", "\n");
    let mansion = "return biomeID == dark_forest || biomeID == dark_forest_hills;";
    assert_eq!(finders.matches(mansion).count(), 1);
    finders = finders.replace(mansion, "return biomeID == dark_forest || biomeID == dark_forest_hills || (mc == MC_NEWEST+1 && biomeID == pale_garden);");
    for (anchor, check) in [
        (
            "// emulate order-dependent biome generation MC-241546",
            "if (engine_stopped()) return out;",
        ),
        (
            "int x = p.x + (int)(sin(ang) * rad);",
            // Upstream only replaces the position on a strictly smaller
            // unsigned fitness. Zero is already an exact optimum.
            "if (*fitness == 0 || engine_stopped()) return;",
        ),
        (
            "if (j >= -5 && j <= 5 && k >= -5 && k <= 5)",
            "if (engine_stopped()) return spawn;",
        ),
        (
            "if (g->mc >= MC_1_18)\n                    id = sampleBiomeNoise",
            "if (engine_stopped()) return 0;",
        ),
    ] {
        assert_eq!(finders.matches(anchor).count(), 1, "finder hook: {anchor}");
        finders = finders.replace(anchor, &format!("{check}\n                {anchor}"));
    }
    let adapted = std::path::PathBuf::from(std::env::var_os("OUT_DIR").unwrap()).join("finders.c");
    fs::write(
        &adapted,
        format!("#define getBiomeAt engine_biome_at\nextern int engine_stopped(void);\n{finders}"),
    )
    .unwrap();
    scalar
        .file(adapted)
        .file("native/engine.c")
        .compile("cubiomes_scalar");
    cc::Build::new()
        .include(source)
        .flag("-std=gnu11")
        .flag("-mavx2")
        .flag("-mstackrealign")
        .flag("-ffp-contract=off")
        .flag("-fwrapv")
        .file("native/avx2.c")
        .compile("climate_avx2");
}
