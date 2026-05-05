const assert = require('assert');
const { paginate } = require('../utils/helpers');

const rows = Array.from({ length: 50 }, (_, i) => i + 1);

// Test 1: paginate slices rows correctly
const r1 = paginate(rows, 1, 10);
assert.strictEqual(r1.data.length, 10);
assert.strictEqual(r1.total, 50);
assert.strictEqual(r1.totalPages, 5);
console.log('PASS paginate returns correct slice and metadata');

// Test 2: paginate clamps limit to 100
const r2 = paginate(rows, 1, 999);
assert.strictEqual(r2.limit, 100);
console.log('PASS paginate clamps limit to max 100');

// Test 3: paginate returns correct page items
const r3 = paginate(rows, 2, 5);
assert.deepStrictEqual(r3.data, [6, 7, 8, 9, 10]);
console.log('PASS paginate returns correct items for page 2');

console.log('\nAll tests passed.');
