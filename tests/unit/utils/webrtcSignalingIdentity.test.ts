import { describe, it, expect } from 'vitest';
import {
  OutboundIceGate,
  beginNegotiation,
  buildSignalingOutbound,
  canStampCloudIce,
  clearWebRTCSessionId,
  createUserSignalingIdentity,
  parseMintedClientId,
  parseSessionId,
} from '@/utils/webrtcSignalingIdentity';

describe('webrtcSignalingIdentity', () => {
  it('parses minted client_id from top-level metadata', () => {
    expect(parseMintedClientId({ client_id: 'cid-1', data: {} })).toBe('cid-1');
  });

  it('ignores missing client_id without throwing', () => {
    expect(parseMintedClientId({ data: { deviceVersion: '1.0' } })).toBeUndefined();
  });

  it('parses session_id from answer', () => {
    expect(parseSessionId({ session_id: 'sid-9', data: 'sdp' })).toBe('sid-9');
  });

  it('stamps cloud offer with client_id and clientType=user', () => {
    const identity = createUserSignalingIdentity('cloud');
    identity.cloudClientId = 'cid-1';
    const msg = buildSignalingOutbound(identity, 'offer', { sd: 'sdp' });
    expect(msg.client_id).toBe('cid-1');
    expect(msg.data).toEqual({ sd: 'sdp', clientType: 'user' });
  });

  it('stamps cloud ICE with client_id and session_id', () => {
    const identity = createUserSignalingIdentity('cloud');
    identity.cloudClientId = 'cid-1';
    identity.webrtcSessionId = 'sid-1';
    const msg = buildSignalingOutbound(identity, 'new-ice-candidate', {
      candidate: 'c',
    });
    expect(msg.client_id).toBe('cid-1');
    expect(msg.session_id).toBe('sid-1');
  });

  it('lan mode does not require client_id but sets offer clientType', () => {
    const identity = createUserSignalingIdentity('lan');
    const msg = buildSignalingOutbound(identity, 'offer', { sd: 'sdp' });
    expect(msg.client_id).toBeUndefined();
    expect(msg.data).toEqual({ sd: 'sdp', clientType: 'user' });
  });

  it('canStampCloudIce is false for cloud without session_id', () => {
    expect(canStampCloudIce(createUserSignalingIdentity('cloud'))).toBe(false);
  });

  it('canStampCloudIce is true for lan and cloud with session_id', () => {
    expect(canStampCloudIce(createUserSignalingIdentity('lan'))).toBe(true);
    const cloud = createUserSignalingIdentity('cloud');
    cloud.webrtcSessionId = 'sid';
    expect(canStampCloudIce(cloud)).toBe(true);
  });

  it('clearWebRTCSessionId keeps cloudClientId', () => {
    const identity = createUserSignalingIdentity('cloud');
    identity.cloudClientId = 'cid';
    identity.webrtcSessionId = 'sid';
    clearWebRTCSessionId(identity);
    expect(identity.webrtcSessionId).toBeUndefined();
    expect(identity.cloudClientId).toBe('cid');
  });

  it('beginNegotiation bumps epoch and drops the previous session id', () => {
    const identity = createUserSignalingIdentity('cloud');
    identity.cloudClientId = 'cid';
    identity.webrtcSessionId = 'sid-old';
    expect(beginNegotiation(identity)).toBe(1);
    expect(identity.webrtcSessionId).toBeUndefined();
    expect(identity.cloudClientId).toBe('cid');
    expect(beginNegotiation(identity)).toBe(2);
  });
});

describe('OutboundIceGate', () => {
  const cand = (id: string): RTCIceCandidateInit => ({ candidate: id });

  it('holds cloud ICE until session_id then flush in order', () => {
    const gate = new OutboundIceGate();
    const identity = createUserSignalingIdentity('cloud');

    expect(gate.push(identity, cand('a'))).toEqual([]);
    expect(gate.push(identity, cand('b'))).toEqual([]);

    identity.webrtcSessionId = 'sid-1';
    expect(gate.flush(identity)).toEqual([cand('a'), cand('b')]);
    expect(gate.flush(identity)).toEqual([]);
  });

  it('sends immediately once cloud session_id is known', () => {
    const gate = new OutboundIceGate();
    const identity = createUserSignalingIdentity('cloud');
    identity.webrtcSessionId = 'sid-1';
    expect(gate.push(identity, cand('c'))).toEqual([cand('c')]);
  });

  it('never buffers in lan mode', () => {
    const gate = new OutboundIceGate();
    const identity = createUserSignalingIdentity('lan');
    expect(gate.push(identity, cand('d'))).toEqual([cand('d')]);
    expect(gate.flush(identity)).toEqual([]);
  });

  it('clear drops held candidates', () => {
    const gate = new OutboundIceGate();
    const identity = createUserSignalingIdentity('cloud');
    gate.push(identity, cand('e'));
    gate.clear();
    identity.webrtcSessionId = 'sid';
    expect(gate.flush(identity)).toEqual([]);
  });

  it('does not flush candidates gathered in a previous epoch', () => {
    const gate = new OutboundIceGate();
    const identity = createUserSignalingIdentity('cloud');
    beginNegotiation(identity);
    expect(gate.push(identity, cand('old'))).toEqual([]);

    beginNegotiation(identity);
    expect(gate.push(identity, cand('new'))).toEqual([]);
    identity.webrtcSessionId = 'sid-new';

    expect(gate.flush(identity)).toEqual([cand('new')]);
    expect(gate.flush(identity)).toEqual([]);
  });
});
