import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createGame, getPublicView } from '../../src/engine/index.js';
import { isMyTurn, turnKey } from '../../public/js/device.js';

const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

describe('extra telefono', () => {
  it('"tocca a te" vale solo per chi deve agire', () => {
    const v = getPublicView(createGame({ playerIds: ids, seed: 3 }));
    assert.equal(isMyTurn(v, v.presidentId), true);
    const other = ids.find((id) => id !== v.presidentId);
    assert.equal(isMyTurn(v, other), false);
    assert.equal(turnKey(v, other), null);
    assert.ok(turnKey(v, v.presidentId));
    assert.equal(isMyTurn(null, 'a'), false);
  });
});
