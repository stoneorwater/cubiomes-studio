// Leaf indices in the pinned Winter Drop tree. The official Spring to Life
// report changes only these 20 labels. version_audit.py checks the boxes.
static inline int spring_pale_leaf(int leaf) {
    switch (leaf) {
        case 835: case 836: case 837: case 1622: case 1893: case 1895:
        case 2097: case 2412: case 2670: case 2671: case 2672: case 4758:
        case 4760: case 5259: case 5260: case 5262: case 5264: case 5581:
        case 5771: case 6817: return 1;
        default: return 0;
    }
}
