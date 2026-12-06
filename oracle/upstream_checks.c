/* tests.c's default main disables the generation checks. Use the four published
   quick hashes that correspond to the version range served by this project. */
#define main upstream_example_main
#include "../vendor/cubiomes/tests.c"
#undef main
int main(void) {
    const int versions[] = {MC_1_20_6, MC_1_19_4, MC_1_19_2, MC_1_18_2};
    const uint32_t hashes[] = {0x0f8888ab, 0x391c36ec, 0xea3e8c1c, 0xade7f891};
    return !testBiomeGen1x1(versions,hashes,0,6,1,4);
}
