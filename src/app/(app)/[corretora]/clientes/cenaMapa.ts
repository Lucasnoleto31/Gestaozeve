// A cena 3D do mapa de clientes por estado (aba Mapa da tela Clientes): cada estado é um bloco, e a altura
// e o tom do bloco dizem o valor. Sem React: quem monta é MapaEstados.tsx, que carrega este módulo só no
// navegador (import()), para a three.js e o contorno dos estados não entrarem nas outras telas.
//
// Sem luzes: a cor de cada face é calculada aqui e gravada nos vértices. O topo leva o tom exato do valor;
// as paredes, o mesmo tom misturado com a cor do cartão (mais ou menos, conforme o lado para onde a parede
// olha). Assim o desenho fica chapado como o resto do sistema e funciona igual nos dois temas.
import {
  BufferGeometry, Color, ExtrudeGeometry, Float32BufferAttribute, LineBasicMaterial, LineLoop, Mesh, MeshBasicMaterial,
  OrthographicCamera, Raycaster, SRGBColorSpace, Scene, Shape, Vector2, Vector3, WebGLRenderer,
} from 'three'
import { CONTORNO_UF } from '@/lib/geo/contornoUf'

export type Rgb = [number, number, number]   // 0 a 255, como no CSS
export type CoresMapa = {
  fundo: Rgb     // a cor do cartão onde o mapa está: as paredes puxam para ela e o fio entre os estados é dela
  tinta: Rgb     // o tom do maior valor
  apagado: Rgb   // estado sem cliente
}
export type OpcoesCena = {
  alvo: HTMLElement             // onde o desenho entra (ocupa a caixa inteira)
  camadaRotulos: HTMLElement    // por cima do desenho: os rótulos "SP 485"
  classeRotulo: string
  cores: CoresMapa
  valores: Record<string, number>
  semMovimento: boolean         // prefers-reduced-motion: nada de transição
  aoEscolher: (uf: string | null) => void   // toque ou clique num estado (null = fora de todos)
  aoPassar: (uf: string | null) => void     // mouse em cima de um estado
}
export type Cena = {
  mudarValores: (valores: Record<string, number>) => void
  mudarCores: (cores: CoresMapa) => void
  destacar: (uf: string | null) => void
  girar: (graus: number) => void
  centralizar: () => void   // volta para a vista do começo: de frente, com o norte para cima
  destruir: () => void
}

// O mapa cabe numa caixa de lado 1 (a maior dimensão do Brasil), no chão z = 0; a altura sobe em z.
// O país inteiro é uma placa com a espessura ALTURA_BASE (estado sem cliente fica nela); o que passa disso é
// proporcional ao valor, até ALTURA_MAX no estado com o maior valor.
const ALTURA_BASE = 0.03
const ALTURA_MAX = 0.19
const GRAU = Math.PI / 180
// A câmera começa de frente, vista do sul e de cima, com o norte para cima: o Brasil como se vê num mapa
// (Lucas, 22/11/2026, sobre a primeira versão, que abria girada: "O nosso mapa está torto")
const AZIMUTE_INICIAL = 0
const ELEVACAO_INICIAL = 60 * GRAU
const ELEVACAO_MIN = 28 * GRAU, ELEVACAO_MAX = 84 * GRAU
const DISTANCIA = 4
const MARGEM = 1.03
const TRANSICAO_MS = 180
// De onde "vem a luz" no chão (oeste-sudoeste): a parede que olha para lá fica mais perto do tom do topo
const LUZ = new Vector2(-0.92, -0.38).normalize()
const MISTURA_CLARA = 0.3, MISTURA_ESCURA = 0.58
// Com um estado em destaque, os outros recuam para perto da cor do cartão
const RECUO = 0.55

const mercator = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * GRAU) / 2)) / GRAU
const mistura = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const suave = (p: number) => 1 - (1 - p) ** 3
// Quanto de uma transição já passou, de 0 a 1 (a hora do quadro pode vir um pouco antes da hora em que a
// transição foi pedida: sem o piso em 0 o primeiro quadro andaria para trás)
const andamento = (agora: number, inicio: number) => Math.max(0, Math.min(1, (agora - inicio) / TRANSICAO_MS))
// Um ponto do contorno como a geometria o guarda (32 bits), para achar o ponto a partir do vértice
const chave = (x: number, y: number) => `${Math.fround(x)},${Math.fround(y)}`

// O casco convexo de um conjunto de pontos (cadeia monótona de Andrew)
function cascoConvexo(pontos: Vector2[]): Vector2[] {
  const ps = [...pontos].sort((a, b) => a.x - b.x || a.y - b.y)
  if (ps.length < 3) return ps
  const vira = (o: Vector2, a: Vector2, b: Vector2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
  const metade = (lista: Vector2[]) => {
    const h: Vector2[] = []
    for (const p of lista) { while (h.length >= 2 && vira(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p) }
    h.pop()
    return h
  }
  return [...metade(ps), ...metade([...ps].reverse())]
}

// Quanto a parede se afasta da luz em cada ponto do contorno (0 = de frente, 1 = de costas). A direção da
// parede é tirada de um trecho do contorno, não de cada segmento: a fronteira é serrilhada, e segmento a
// segmento a parede ficaria listrada.
function sombrasDoAnel(a: Vector2[]): number[] {
  const n = a.length
  let area = 0
  for (let i = 0; i < n; i++) { const p = a[i], q = a[(i + 1) % n]; area += p.x * q.y - q.x * p.y }
  const sentido = area >= 0 ? 1 : -1
  const trecho = Math.min(8, Math.max(1, Math.round(n * 0.04)))
  return a.map((_, i) => {
    const p = a[(i - trecho + n) % n], q = a[(i + trecho) % n]
    const tx = q.x - p.x, ty = q.y - p.y, comprimento = Math.hypot(tx, ty) || 1
    const nx = (sentido * ty) / comprimento, ny = (-sentido * tx) / comprimento   // para fora do estado
    return (1 - (nx * LUZ.x + ny * LUZ.y)) / 2
  })
}

type Estado = {
  uf: string
  malha: Mesh
  cor: Float32BufferAttribute
  parede: Float32Array      // por vértice: -1 no topo e no fundo; nas paredes, quanto a face se afasta da luz (0 a 1)
  centro: Vector2           // onde o rótulo fica, no chão
  valor: number
  altura: number            // a altura desenhada agora
  de: number; para: number  // transição da altura
  rotulo: HTMLElement
  numero: HTMLElement
}

export function criarCena(o: OpcoesCena): Cena {
  const { alvo, camadaRotulos } = o
  const renderer = new WebGLRenderer({ antialias: true, alpha: true })   // sem WebGL isto lança erro: quem chama trata
  renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = SRGBColorSpace
  const tela = renderer.domElement
  tela.style.cssText = 'display:block;width:100%;height:100%;touch-action:pan-y;outline:none'
  tela.setAttribute('aria-hidden', 'true')
  alvo.appendChild(tela)

  const cena = new Scene()
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 20)
  const material = new MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
  const fio = new LineBasicMaterial()
  const corAux = new Color()

  // ── o contorno vira blocos ────────────────────────────────────────────────
  // projeção de Mercator, centrada e reduzida para a maior dimensão valer 1
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  const projetado = CONTORNO_UF.map(e => ({
    uf: e.uf,
    aneis: e.aneis.map(a => {
      const pts: Vector2[] = []
      for (let i = 0; i < a.length; i += 2) {
        const x = a[i], y = mercator(a[i + 1])
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
        pts.push(new Vector2(x, y))
      }
      return pts
    }),
  }))
  const escala = 1 / Math.max(x1 - x0, y1 - y0), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  const todos: Vector2[] = []
  for (const e of projetado) for (const a of e.aneis) for (const p of a) { p.set((p.x - cx) * escala, (p.y - cy) * escala); todos.push(p) }
  // o casco convexo do país: bastam esses pontos para saber quanto o mapa ocupa na tela em qualquer giro
  const casco = cascoConvexo(todos)

  const estados: Estado[] = projetado.map(e => {
    const formas = e.aneis.map(a => new Shape(a))
    const geo = new ExtrudeGeometry(formas, { depth: 1, bevelEnabled: false, steps: 1, curveSegments: 1 })
    const pos = geo.getAttribute('position'), normal = geo.getAttribute('normal')
    const sombraDoPonto = new Map<string, number>()
    for (const a of e.aneis) sombrasDoAnel(a).forEach((s, i) => sombraDoPonto.set(chave(a[i].x, a[i].y), s))
    const parede = new Float32Array(pos.count)
    for (let i = 0; i < pos.count; i++) {
      // topo e fundo têm a normal em z; a parede é vertical: leva a sombra do ponto do contorno em que está
      // (se o ponto não for achado, vale a direção da própria face)
      parede[i] = Math.abs(normal.getZ(i)) > 0.5 ? -1
        : sombraDoPonto.get(chave(pos.getX(i), pos.getY(i))) ?? (1 - (normal.getX(i) * LUZ.x + normal.getY(i) * LUZ.y)) / 2
    }
    const cor = new Float32BufferAttribute(new Float32Array(pos.count * 3), 3)
    geo.setAttribute('color', cor)
    const malha = new Mesh(geo, material)
    malha.userData.uf = e.uf
    malha.scale.z = ALTURA_BASE
    // o fio no alto do bloco, na cor do cartão: separa os estados vizinhos de mesmo tom
    for (const a of e.aneis) {
      const v = new Float32Array(a.length * 3)
      a.forEach((p, i) => { v[i * 3] = p.x; v[i * 3 + 1] = p.y; v[i * 3 + 2] = 1 })
      const g = new BufferGeometry()
      g.setAttribute('position', new Float32BufferAttribute(v, 3))
      malha.add(new LineLoop(g, fio))
    }
    cena.add(malha)

    // centro de área do maior anel: onde o rótulo fica
    const maior = e.aneis[0]
    let area = 0, mx = 0, my = 0
    for (let i = 0; i < maior.length; i++) {
      const p = maior[i], q = maior[(i + 1) % maior.length]
      const c = p.x * q.y - q.x * p.y
      area += c; mx += (p.x + q.x) * c; my += (p.y + q.y) * c
    }
    const centro = Math.abs(area) > 1e-9 ? new Vector2(mx / (3 * area), my / (3 * area)) : maior[0].clone()

    const rotulo = document.createElement('span')
    rotulo.className = o.classeRotulo
    rotulo.style.display = 'none'
    rotulo.append(e.uf + ' ')
    const numero = document.createElement('b')
    rotulo.appendChild(numero)
    camadaRotulos.appendChild(rotulo)
    return { uf: e.uf, malha, cor, parede, centro, valor: 0, altura: ALTURA_BASE, de: ALTURA_BASE, para: ALTURA_BASE, rotulo, numero }
  })
  const malhas = estados.map(e => e.malha)
  const porUf = new Map(estados.map(e => [e.uf, e]))

  // ── estado da cena ────────────────────────────────────────────────────────
  let cores = o.cores
  let maximo = 0
  let destaque: string | null = null
  let azimute = AZIMUTE_INICIAL, elevacao = ELEVACAO_INICIAL
  // a câmera caminhando para onde os botões mandam (girar e centralizar); o arrasto mexe direto
  let camDe = { az: azimute, el: elevacao }, camPara = { az: azimute, el: elevacao }, camInicio = 0
  let alturaInicio = 0
  let largura = 0, altura = 0
  let quadro = 0
  let vivo = true

  const alturaDe = (valor: number) => ALTURA_BASE + (valor > 0 && maximo > 0 ? (ALTURA_MAX - ALTURA_BASE) * (valor / maximo) : 0)
  // o tom do topo: do apagado puxado para a tinta até a tinta inteira (raiz quadrada, para os estados pequenos não sumirem)
  const tomDe = (valor: number): Rgb => (valor > 0 && maximo > 0 ? mistura(mistura(cores.apagado, cores.tinta, 0.24), cores.tinta, Math.sqrt(valor / maximo)) : cores.apagado)

  function pintar() {
    fio.color.setRGB(cores.fundo[0] / 255, cores.fundo[1] / 255, cores.fundo[2] / 255, SRGBColorSpace)
    for (const e of estados) {
      let topo = tomDe(e.valor)
      if (destaque && destaque !== e.uf) topo = mistura(topo, cores.fundo, RECUO)
      const v = e.cor.array as Float32Array
      // as paredes têm poucos tons diferentes: guarda o tom já convertido por nível de mistura
      const feitos = new Map<number, [number, number, number]>()
      for (let i = 0; i < e.parede.length; i++) {
        const nivel = e.parede[i] < 0 ? -1 : Math.round(e.parede[i] * 24)
        let c = feitos.get(nivel)
        if (!c) {
          const rgb = nivel < 0 ? topo : mistura(topo, cores.fundo, MISTURA_CLARA + (MISTURA_ESCURA - MISTURA_CLARA) * (nivel / 24))
          corAux.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, SRGBColorSpace)
          c = [corAux.r, corAux.g, corAux.b]
          feitos.set(nivel, c)
        }
        v[i * 3] = c[0]; v[i * 3 + 1] = c[1]; v[i * 3 + 2] = c[2]
      }
      e.cor.needsUpdate = true
    }
  }

  function enquadrar() {
    const sen = Math.sin(elevacao), cos = Math.cos(elevacao)
    // o que o mapa ocupa na tela neste giro: para os lados, o casco do país; para cima, o casco deitado mais
    // o bloco mais alto (como se estivesse na borda de trás); para baixo, o chão da borda da frente
    const dx = Math.cos(azimute), dy = Math.sin(azimute)   // a direita da tela, no chão; o fundo é (-dy, dx)
    let esq = Infinity, dir = -Infinity, baixo = Infinity, cima = -Infinity
    for (const p of casco) {
      const x = p.x * dx + p.y * dy, y = (-p.x * dy + p.y * dx) * sen
      if (x < esq) esq = x; if (x > dir) dir = x; if (y < baixo) baixo = y; if (y > cima) cima = y
    }
    cima += ALTURA_MAX * cos
    const porPixel = Math.max((dir - esq) / largura, (cima - baixo) / altura) * MARGEM
    const centro = (esq + dir) / 2, meio = (cima + baixo) / 2
    camera.left = centro - (porPixel * largura) / 2; camera.right = centro + (porPixel * largura) / 2
    camera.top = meio + (porPixel * altura) / 2; camera.bottom = meio - (porPixel * altura) / 2
    camera.position.set(DISTANCIA * Math.sin(azimute) * cos, -DISTANCIA * Math.cos(azimute) * cos, DISTANCIA * sen)
    camera.up.set(0, 0, 1)
    camera.lookAt(0, 0, 0)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }

  // Os rótulos: os maiores valores primeiro (o estado em destaque na frente de todos). Cada um tenta ficar
  // em cima do seu bloco; se cairia sobre outro já posto, tenta ao lado, embaixo, nas diagonais e um pouco
  // mais longe; se não couber em nenhum lugar, fica de fora (o número continua na tabela e no toque).
  const ponto = new Vector3()
  type Caixa = [number, number, number, number]   // esquerda, cima, direita, baixo
  // onde o centro da plaquinha pode ficar, em meias larguras e meias alturas a partir do ponto do estado
  const LUGARES: [number, number][] = [[0, -1], [1, 0], [-1, 0], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1], [0, -2], [1.7, -1], [-1.7, -1], [2, 0], [-2, 0]]
  function rotular() {
    const maxRotulos = largura < 480 ? 9 : 16
    const postos: Caixa[] = []
    const livre = (c: Caixa) => c[0] >= 2 && c[2] <= largura - 2 && c[1] >= 2 && c[3] <= altura - 2
      && !postos.some(p => c[0] < p[2] + 2 && c[2] > p[0] - 2 && c[1] < p[3] + 2 && c[3] > p[1] - 2)
    const ordem = [...estados].sort((a, b) => (b.uf === destaque ? 1 : 0) - (a.uf === destaque ? 1 : 0) || b.valor - a.valor)
    for (const e of ordem) {
      let posto: Caixa | null = null
      if (e.valor > 0 && postos.length < maxRotulos) {
        ponto.set(e.centro.x, e.centro.y, e.altura).project(camera)
        const x = (ponto.x * 0.5 + 0.5) * largura, y = (-ponto.y * 0.5 + 0.5) * altura
        const texto = e.valor.toLocaleString('pt-BR')
        if (e.numero.textContent !== texto) e.numero.textContent = texto
        const w = 16 + 7 * (3 + texto.length), h = 22
        const dx = w / 2 + 5, dy = h / 2 + 5
        for (const [lx, ly] of LUGARES) {
          const cx = x + lx * dx, cy = y + ly * dy
          const caixa: Caixa = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2]
          if (livre(caixa)) { posto = caixa; break }
        }
        if (posto) {
          postos.push(posto)
          // a plaquinha é centrada na caixa reservada (a largura real pode ser um pouco menor que a estimada)
          e.rotulo.style.transform = `translate(${Math.round((posto[0] + posto[2]) / 2)}px, ${Math.round((posto[1] + posto[3]) / 2)}px) translate(-50%, -50%)`
        }
      }
      e.rotulo.style.display = posto ? '' : 'none'
    }
  }

  function desenhar(agora: number) {
    quadro = 0
    if (!vivo || !largura || !altura) return
    let segue = false
    // a altura caminhando para o valor novo
    const pa = o.semMovimento ? 1 : andamento(agora, alturaInicio)
    for (const e of estados) {
      if (e.altura !== e.para) {
        e.altura = pa >= 1 ? e.para : e.de + (e.para - e.de) * suave(pa)
        e.malha.scale.z = e.altura
      }
    }
    if (pa < 1) segue = true
    // a câmera indo para onde um botão mandou
    if (azimute !== camPara.az || elevacao !== camPara.el) {
      const pc = o.semMovimento ? 1 : andamento(agora, camInicio)
      azimute = pc >= 1 ? camPara.az : camDe.az + (camPara.az - camDe.az) * suave(pc)
      elevacao = pc >= 1 ? camPara.el : camDe.el + (camPara.el - camDe.el) * suave(pc)
      if (pc < 1) segue = true
    }
    enquadrar()
    renderer.render(cena, camera)
    rotular()
    if (segue) pedir()
  }
  function pedir() { if (vivo && !quadro) quadro = requestAnimationFrame(desenhar) }

  function medir() {
    const w = alvo.clientWidth, h = alvo.clientHeight
    if (!w || !h || (w === largura && h === altura)) return
    largura = w; altura = h
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(w, h, false)
    pedir()
  }

  function irPara(az: number, el: number) {
    camDe = { az: azimute, el: elevacao }
    camPara = { az, el }
    camInicio = performance.now()
    pedir()
  }

  function aplicarValores(valores: Record<string, number>, comTransicao: boolean) {
    maximo = 0
    for (const e of estados) { e.valor = Math.max(0, Number(valores[e.uf]) || 0); if (e.valor > maximo) maximo = e.valor }
    alturaInicio = comTransicao ? performance.now() : -Infinity
    for (const e of estados) { e.de = e.altura; e.para = alturaDe(e.valor) }
    pintar()
    pedir()
  }

  // ── o dedo e o mouse ──────────────────────────────────────────────────────
  const mira = new Raycaster()
  const ndc = new Vector2()
  function ufEm(clientX: number, clientY: number): string | null {
    const r = tela.getBoundingClientRect()
    if (!r.width || !r.height) return null
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1)
    mira.setFromCamera(ndc, camera)
    const achado = mira.intersectObjects(malhas, false)[0]
    return achado ? (achado.object.userData.uf as string) : null
  }

  let arrasto: { id: number; x: number; y: number; andou: number } | null = null
  let sobre: string | null = null
  const passar = (uf: string | null) => { if (uf !== sobre) { sobre = uf; tela.style.cursor = uf ? 'pointer' : 'grab'; o.aoPassar(uf) } }
  function aoDescer(ev: PointerEvent) {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return
    arrasto = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, andou: 0 }
    try { tela.setPointerCapture(ev.pointerId) } catch { /* ponteiro que já saiu */ }
  }
  function aoMover(ev: PointerEvent) {
    if (!arrasto || arrasto.id !== ev.pointerId) {
      if (ev.pointerType === 'mouse') passar(ufEm(ev.clientX, ev.clientY))
      return
    }
    const dx = ev.clientX - arrasto.x, dy = ev.clientY - arrasto.y
    arrasto.x = ev.clientX; arrasto.y = ev.clientY
    arrasto.andou += Math.abs(dx) + Math.abs(dy)
    if (arrasto.andou < 5) return
    tela.style.cursor = 'grabbing'
    // arrastar de um lado ao outro da caixa dá meia volta; no toque o dedo só gira (para cima e para baixo a página rola)
    azimute -= (dx / Math.max(largura, 1)) * Math.PI
    if (ev.pointerType === 'mouse') elevacao = Math.min(ELEVACAO_MAX, Math.max(ELEVACAO_MIN, elevacao + (dy / Math.max(altura, 1)) * Math.PI * 0.6))
    camPara = { az: azimute, el: elevacao }   // o arrasto manda: larga o caminho de um botão que estivesse em curso
    pedir()
  }
  function aoSubir(ev: PointerEvent) {
    if (!arrasto || arrasto.id !== ev.pointerId) return
    const foiToque = arrasto.andou < 5
    arrasto = null
    try { tela.releasePointerCapture(ev.pointerId) } catch { /* já solto */ }
    tela.style.cursor = sobre ? 'pointer' : 'grab'
    if (foiToque) o.aoEscolher(ufEm(ev.clientX, ev.clientY))
  }
  function aoCancelar(ev: PointerEvent) {
    if (arrasto?.id === ev.pointerId) arrasto = null
  }
  const aoSair = () => { if (!arrasto) passar(null) }
  const aoPerder = (ev: Event) => ev.preventDefault()
  const aoVoltar = () => { pintar(); pedir() }

  tela.style.cursor = 'grab'
  tela.addEventListener('pointerdown', aoDescer)
  tela.addEventListener('pointermove', aoMover)
  tela.addEventListener('pointerup', aoSubir)
  tela.addEventListener('pointercancel', aoCancelar)
  tela.addEventListener('pointerleave', aoSair)
  tela.addEventListener('webglcontextlost', aoPerder)
  tela.addEventListener('webglcontextrestored', aoVoltar)
  const observador = new ResizeObserver(medir)
  observador.observe(alvo)

  aplicarValores(o.valores, false)
  medir()

  return {
    mudarValores: valores => aplicarValores(valores, true),
    mudarCores: novas => { cores = novas; pintar(); pedir() },
    destacar: uf => {
      const novo = uf && porUf.has(uf) ? uf : null
      if (novo === destaque) return
      destaque = novo
      pintar()
      pedir()
    },
    girar: graus => irPara(camPara.az + graus * GRAU, camPara.el),   // a partir de onde já estava indo: dois toques somam
    centralizar: () => {
      // pelo caminho mais curto: de 350° volta 10°, não 350°
      const volta = Math.PI * 2, falta = ((AZIMUTE_INICIAL - azimute) % volta + volta * 1.5) % volta - Math.PI
      irPara(azimute + falta, ELEVACAO_INICIAL)
    },
    destruir: () => {
      vivo = false
      if (quadro) cancelAnimationFrame(quadro)
      observador.disconnect()
      tela.removeEventListener('pointerdown', aoDescer)
      tela.removeEventListener('pointermove', aoMover)
      tela.removeEventListener('pointerup', aoSubir)
      tela.removeEventListener('pointercancel', aoCancelar)
      tela.removeEventListener('pointerleave', aoSair)
      tela.removeEventListener('webglcontextlost', aoPerder)
      tela.removeEventListener('webglcontextrestored', aoVoltar)
      for (const e of estados) {
        for (const filho of e.malha.children) (filho as LineLoop).geometry.dispose()
        e.malha.geometry.dispose()
        e.rotulo.remove()
      }
      material.dispose()
      fio.dispose()
      renderer.dispose()
      renderer.forceContextLoss()   // devolve o contexto WebGL já (o navegador tem poucos): a aba pode abrir e fechar várias vezes
      tela.remove()
    },
  }
}
