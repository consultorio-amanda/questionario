/*
 * Protocolo do envio online (usado pelo sistema da Amanda E pela página do paciente).
 *
 * Link:   <página>#<pacote>        o pacote vai depois do "#": o servidor nunca o recebe.
 *         pacote = 'z' + base64url(deflate(JSON))  (ou 'j' + base64url(JSON) sem compressão)
 *         ou link curto 's…' quando as perguntas já estão no catalogo.js da página.
 * Volta:  NA1-<base64url( chave pública temporária (65 bytes) | iv (12) | texto cifrado AES-GCM )>
 *         Cifrado com a chave pública da Amanda (ECDH P-256): só o computador dela abre.
 */
(function (raiz, fabrica) {
  var P = fabrica(raiz);
  if (typeof module === 'object' && module.exports) module.exports = P; else raiz.Protocolo = P;
})(typeof self !== 'undefined' ? self : this, function (raiz) {
  'use strict';
  var cripto = (raiz && raiz.crypto) || (typeof globalThis !== 'undefined' && globalThis.crypto);
  var subtle = cripto && cripto.subtle;
  var ECDH = { name: 'ECDH', namedCurve: 'P-256' };
  var PREFIXO = 'NA1-';

  // ---------- base64url ----------
  function paraB64(bytes) {
    var s = '', i;
    for (i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function deB64(txt) {
    var s = String(txt).replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  var enc = new TextEncoder(), dec = new TextDecoder();

  function fluxo(bytes, transforma) {
    var s = new Blob([bytes]).stream().pipeThrough(transforma);
    return new Response(s).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
  var temCompressao = typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

  /** objeto → texto curto para ir no link */
  function empacotar(obj) {
    var bytes = enc.encode(JSON.stringify(obj));
    if (!temCompressao) return Promise.resolve('j' + paraB64(bytes));
    return fluxo(bytes, new CompressionStream('deflate-raw')).then(function (z) { return 'z' + paraB64(z); });
  }
  function desempacotar(txt) {
    txt = String(txt || '').replace(/^#/, '').trim();
    try {
      if (txt[0] === 'j') return Promise.resolve(JSON.parse(dec.decode(deB64(txt.slice(1)))));
      if (txt[0] === 'z') {
        if (!temCompressao) return Promise.reject(new Error('Este navegador é antigo demais. Atualize o navegador do celular e abra o link de novo.'));
        return fluxo(deB64(txt.slice(1)), new DecompressionStream('deflate-raw')).then(function (b) { return JSON.parse(dec.decode(b)); });
      }
    } catch (e) { /* cai no erro abaixo */ }
    return Promise.reject(new Error('Link incompleto ou danificado. Peça à psicóloga para enviar de novo.'));
  }

  // ---------- chaves ----------
  /** Par de chaves da psicóloga: pública (vai nos links) e privada (fica só no computador dela). */
  function gerarChaves() {
    return subtle.generateKey(ECDH, true, ['deriveBits']).then(function (par) {
      return Promise.all([subtle.exportKey('raw', par.publicKey), subtle.exportKey('jwk', par.privateKey)]);
    }).then(function (r) { return { publica: paraB64(new Uint8Array(r[0])), privada: r[1] }; });
  }
  function chaveAes(privada, publica, uso) {
    return subtle.deriveBits({ name: 'ECDH', public: publica }, privada, 256)
      .then(function (bits) { return subtle.digest('SHA-256', bits); })
      .then(function (h) { return subtle.importKey('raw', h, 'AES-GCM', false, [uso]); });
  }

  /** Paciente: cifra as respostas para a chave pública da psicóloga. */
  function cifrar(publicaB64, obj) {
    var temp, pubTemp, iv = cripto.getRandomValues(new Uint8Array(12));
    return Promise.all([
      subtle.importKey('raw', deB64(publicaB64), ECDH, false, []),
      subtle.generateKey(ECDH, true, ['deriveBits'])
    ]).then(function (r) {
      temp = r[1];
      return Promise.all([chaveAes(temp.privateKey, r[0], 'encrypt'), subtle.exportKey('raw', temp.publicKey)]);
    }).then(function (r) {
      pubTemp = new Uint8Array(r[1]);
      return subtle.encrypt({ name: 'AES-GCM', iv: iv }, r[0], enc.encode(JSON.stringify(obj)));
    }).then(function (c) {
      var cif = new Uint8Array(c), tudo = new Uint8Array(pubTemp.length + 12 + cif.length);
      tudo.set(pubTemp, 0); tudo.set(iv, pubTemp.length); tudo.set(cif, pubTemp.length + 12);
      return PREFIXO + paraB64(tudo);
    });
  }

  /** Acha o código dentro de uma mensagem colada (WhatsApp junta texto, quebra linha etc.). */
  function extrairCodigo(texto) {
    var m = String(texto || '').match(/NA1-[A-Za-z0-9_-]{40,}/);
    return m ? m[0] : null;
  }

  /** Psicóloga: abre o código com a chave privada. */
  function decifrar(privadaJwk, texto) {
    var cod = extrairCodigo(texto);
    if (!cod) return Promise.reject(new Error('Não encontrei um código de respostas (começa com NA1-) no texto colado.'));
    var b = deB64(cod.slice(PREFIXO.length));
    if (b.length < 65 + 12 + 17) return Promise.reject(new Error('O código está incompleto: peça para o paciente copiar de novo.'));
    return Promise.all([
      subtle.importKey('jwk', privadaJwk, ECDH, false, ['deriveBits']),
      subtle.importKey('raw', b.subarray(0, 65), ECDH, false, [])
    ]).then(function (r) { return chaveAes(r[0], r[1], 'decrypt'); })
      .then(function (k) { return subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(65, 77) }, k, b.subarray(77)); })
      .then(function (p) { return JSON.parse(dec.decode(p)); }, function () {
        throw new Error('Não consegui abrir o código. Ele foi copiado pela metade ou foi gerado para outro computador (outra chave).');
      });
  }

  // ---------- link curto ----------
  // s<teste>.<pedido>.<chave>.<resumo>[.<whatsapp>[.<profissional>]]
  // As perguntas ficam no catalogo.js da página; o resumo garante que o texto
  // publicado é exatamente o que o sistema conhecia (senão o link é recusado).
  function resumo(obj) {
    var s = JSON.stringify(obj), h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return h.toString(36);
  }
  function montarCurto(c) {
    var partes = ['s' + c.x, c.p, c.k, c.h, c.w || '', c.a ? encodeURIComponent(c.a) : ''];
    while (!partes[partes.length - 1]) partes.pop();
    return partes.join('.');
  }
  function lerCurto(txt) {
    var p = String(txt || '').replace(/^#/, '').trim().split('.');
    if (p.length < 4 || p[0][0] !== 's') return null;
    return { x: p[0].slice(1), p: p[1], k: p[2], h: p[3], w: p[4] || '', a: p.length > 5 ? decodeURIComponent(p.slice(5).join('.')) : '' };
  }

  /** respostas {1: índice, 2: índice…} ↔ texto "201.3" (um caractere por item, '.' = em branco) */
  function respostasParaTexto(resp, nItens) {
    var s = '';
    for (var i = 1; i <= nItens; i++) s += resp[i] == null ? '.' : String(resp[i]);
    return s;
  }
  function textoParaRespostas(s) {
    var r = {};
    String(s || '').split('').forEach(function (c, i) { if (/\d/.test(c)) r[i + 1] = Number(c); });
    return r;
  }

  return {
    empacotar: empacotar, desempacotar: desempacotar, gerarChaves: gerarChaves,
    cifrar: cifrar, decifrar: decifrar, extrairCodigo: extrairCodigo,
    respostasParaTexto: respostasParaTexto, textoParaRespostas: textoParaRespostas,
    resumo: resumo, montarCurto: montarCurto, lerCurto: lerCurto
  };
});
