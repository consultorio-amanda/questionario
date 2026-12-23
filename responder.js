/* Página do paciente: lê o questionário do link, guarda o rascunho NESTE aparelho e gera o código cifrado. */
(function () {
  'use strict';
  var tela = document.getElementById('tela');
  var barra = document.getElementById('barra');
  var q, resp = {}, quem = '', chave;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function guardar() { try { localStorage.setItem(chave, JSON.stringify({ resp: resp, quem: quem })); } catch (e) { /* modo privado */ } }
  function falha(msg) { tela.innerHTML = '<div class="cartao"><h1>Não foi possível abrir</h1><p class="erro">' + esc(msg) + '</p></div>'; }

  var pacote = location.hash.slice(1);
  if (!pacote) return falha('Este endereço precisa do link completo enviado pela psicóloga.');
  /** Link curto: as perguntas vêm do catalogo.js desta página. */
  function abrirCurto(txt) {
    var c = Protocolo.lerCurto(txt);
    var e = c && typeof Catalogo === 'object' && Catalogo.testes[c.x];
    if (!e) return Promise.reject(new Error('Este questionário não está disponível nesta página. Peça à psicóloga para enviar de novo.'));
    if (Protocolo.resumo(e) !== c.h) return Promise.reject(new Error('Este link é de uma versão diferente do questionário. Peça à psicóloga para enviar de novo.'));
    var q = JSON.parse(JSON.stringify(e));
    q.p = c.p; q.k = c.k; q.a = c.a || Catalogo.prof; if (c.w) q.w = c.w;
    return Promise.resolve(q);
  }

  (pacote[0] === 's' ? abrirCurto(pacote) : Protocolo.desempacotar(pacote)).then(function (obj) {
    q = obj;
    if (!q || !q.p || !q.k || !Array.isArray(q.it)) throw new Error('Link incompleto ou danificado. Peça à psicóloga para enviar de novo.');
    document.title = q.t || 'Questionário';
    chave = 'na-rascunho-' + q.p;
    try { var g = JSON.parse(localStorage.getItem(chave)); if (g) { resp = g.resp || {}; quem = g.quem || ''; } } catch (e) { /* nada guardado */ }
    if (localStorage.getItem(chave + '-feito')) return mostrarCodigo(localStorage.getItem(chave + '-feito'));
    inicio();
  }).catch(function (e) { falha(e.message); });

  function inicio() {
    tela.innerHTML =
      '<p class="de">' + esc(q.a || '') + '</p><h1>' + esc(q.t) + '</h1>' +
      '<div class="cartao"><div class="instrucao">' + esc(q.i || 'Leia cada frase e escolha a resposta que melhor descreve a situação.') + '</div>' +
      '<label class="campo">' + esc(q.r ? 'Quem está respondendo? (' + q.r + ')' : 'Quem está respondendo?') +
      '<input type="text" id="quem" maxlength="60" placeholder="Ex.: mãe, o próprio paciente" value="' + esc(quem) + '"></label>' +
      '<button class="btn" id="comecar">' + (Object.keys(resp).length ? 'Continuar de onde parei' : 'Começar') + '</button></div>' +
      '<p class="nota">São ' + q.it.length + ' perguntas. Suas respostas ficam só neste aparelho até você enviar o código final para a psicóloga; nada é salvo na internet.</p>';
    document.getElementById('comecar').onclick = function () {
      quem = document.getElementById('quem').value.trim(); guardar(); perguntas();
    };
  }

  function opcoesDo(i) { return (q.it[i].o && q.it[i].o.length ? q.it[i].o : q.o) || []; }

  function perguntas() {
    var h = '<p class="de">' + esc(q.a || '') + '</p><h1>' + esc(q.t) + '</h1>';
    if (q.i) h += '<div class="cartao instrucao nota">' + esc(q.i) + '</div>';
    q.it.forEach(function (it, i) {
      var n = i + 1;
      var bl = (q.b || []).filter(function (b) { return n >= b.de && n <= b.ate; })[0];
      if (bl && n === bl.de) h += '<div class="bloco">' + esc(bl.nome) + '</div>';
      h += '<div class="item" id="i' + n + '"><div class="n">' + (bl ? n - bl.de + 1 : n) + '</div><div class="txt">' + esc(it.t) + '</div><div class="opcoes">' +
        opcoesDo(i).map(function (o, k) { return '<button type="button" data-n="' + n + '" data-k="' + k + '"' + (resp[n] === k ? ' class="sel"' : '') + '>' + esc(o) + '</button>'; }).join('') +
        '</div></div>';
    });
    tela.innerHTML = h;
    barra.hidden = false;
    atualizar();
    var primeiro = q.it.findIndex(function (x, i) { return resp[i + 1] == null; });
    if (primeiro > 0) document.getElementById('i' + (primeiro + 1)).scrollIntoView({ block: 'center' });
  }

  function atualizar() {
    var feitos = Object.keys(resp).length;
    document.getElementById('prog').style.width = Math.round(feitos / q.it.length * 100) + '%';
    document.getElementById('conta').textContent = feitos + ' de ' + q.it.length;
  }

  tela.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-n]'); if (!b) return;
    var n = Number(b.dataset.n), k = Number(b.dataset.k);
    resp[n] = k; guardar();
    var item = document.getElementById('i' + n);
    item.classList.remove('falta');
    item.querySelectorAll('button').forEach(function (x) { x.classList.toggle('sel', x === b); });
    atualizar();
    var prox = document.getElementById('i' + (n + 1));
    if (prox && resp[n + 1] == null) setTimeout(function () { prox.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 150);
  });

  document.getElementById('concluir').onclick = function () {
    var faltam = [];
    for (var n = 1; n <= q.it.length; n++) if (resp[n] == null) faltam.push(n);
    if (faltam.length) {
      faltam.forEach(function (n) { document.getElementById('i' + n).classList.add('falta'); });
      document.getElementById('i' + faltam[0]).scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (!confirm('Ficaram ' + faltam.length + ' pergunta(s) sem resposta (marcadas em vermelho). Quer enviar assim mesmo?')) return;
    }
    var d = new Date(), hoje = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    Protocolo.cifrar(q.k, { p: q.p, r: Protocolo.respostasParaTexto(resp, q.it.length), q: quem, d: hoje }).then(function (cod) {
      try { localStorage.setItem(chave + '-feito', cod); } catch (e) { /* ok */ }
      mostrarCodigo(cod);
    }).catch(function () { alert('Não foi possível gerar o código neste navegador. Tente abrir o link no Chrome ou no Safari atualizado.'); });
  };

  function mostrarCodigo(cod) {
    barra.hidden = true;
    window.scrollTo(0, 0);
    var msg = 'Respostas do questionário "' + q.t + '":\n' + cod;
    var zap = 'https://wa.me/' + (q.w ? String(q.w).replace(/\D/g, '') : '') + '?text=' + encodeURIComponent(msg);
    tela.innerHTML =
      '<div class="cartao"><div class="ok">✅</div><h1>Pronto, obrigado!</h1>' +
      '<p>Falta só um passo: <strong>envie o código abaixo para a psicóloga</strong>. Ele está protegido: só ela consegue abrir.</p>' +
      '<a class="btn verde" href="' + esc(zap) + '" target="_blank" rel="noopener">Enviar pelo WhatsApp</a>' +
      '<button class="btn claro" id="copiar">Copiar código</button>' +
      '<p class="nota" style="margin-top:16px">Se preferir, copie e mande por e-mail ou mensagem:</p>' +
      '<textarea id="cod" rows="5" readonly>' + esc(cod) + '</textarea></div>' +
      '<p class="nota">Errou alguma resposta? <button class="btn claro" id="refazer" style="width:auto;padding:6px 12px;margin:0">Revisar respostas</button></p>';
    document.getElementById('copiar').onclick = function () {
      var t = document.getElementById('cod');
      (navigator.clipboard ? navigator.clipboard.writeText(cod) : Promise.reject()).catch(function () { t.select(); document.execCommand('copy'); })
        .then(function () { document.getElementById('copiar').textContent = 'Copiado ✓'; });
    };
    document.getElementById('refazer').onclick = function () { localStorage.removeItem(chave + '-feito'); perguntas(); };
  }
})();
