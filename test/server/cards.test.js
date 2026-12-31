import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { CardHub } from '../../src/server/cardhub.js';
import { Hub } from '../../src/server/hub.js';

const client = (ip = '1.1.1.1') => {
  const c = { ip, session: null, out: [], send: (m) => c.out.push(m), close() {} };
  c.last = (type) => c.out.findLast((m) => m.type === type);
  return c;
};

describe('stanze dei giochi di carte', () => {
  const setup = () => {
    const parliament = new Hub();
    const hub = new CardHub({ parliament });
    const a = client();
    hub.handle(a, { type: 'createRoom', game: 'lanterne', name: 'Ada', password: 'prova' });
    const b = client();
    hub.handle(b, { type: 'joinRoom', code: a.last('joined').code, password: 'prova', name: 'Bo' });
    return { hub, parliament, a, b, code: a.last('joined').code };
  };

  it('crea, fa entrare e inizia; ognuno non vede la propria mano', () => {
    const { hub, a, b } = setup();
    hub.handle(b, { type: 'start' });
    assert.equal(b.last('error').code, 'not_host');
    hub.handle(a, { type: 'start' });
    const st = a.last('state');
    assert.equal(st.room.status, 'playing');
    assert.equal(st.game.hands[st.you.id][0].color, undefined);
    assert.ok(!JSON.stringify(st).includes('password'));
  });

  it("l'ingresso di Haraki riconosce il gioco e limita i tentativi", () => {
    const { hub, parliament, code } = setup();
    assert.equal(hub.locate('2.2.2.2', code, 'prova'), 'lanterne');
    const p = client();
    parliament.handle(p, { type: 'createRoom', name: 'Cy', password: 'prova' });
    assert.equal(hub.locate('2.2.2.2', p.last('joined').code, 'prova'), 'parliament');
    for (let i = 0; i < 10; i++) assert.throws(() => hub.locate('3.3.3.3', code, 'no'), { code: 'wrong_credentials' });
    assert.throws(() => hub.locate('3.3.3.3', code, 'prova'), { code: 'too_many_attempts' });
  });

  it('si riprende il posto col token', () => {
    const { hub, a, code } = setup();
    const token = a.last('joined').token;
    hub.disconnect(a);
    const again = client();
    hub.handle(again, { type: 'resume', code, token });
    assert.equal(again.last('state').room.players[0].connected, true);
  });
});
