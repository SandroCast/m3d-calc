# M3D Calc — Calculadora Mercado3D

Calculadora de custo e preço para impressão 3D.

Web/PWA hoje, pronta para virar app mobile: o cálculo fica em `engine.js` (JavaScript puro, sem tela),
os valores padrão em `presets.js`, e a interface em `index.html` + `app.js` + `styles.css`.

## Estrutura
| Arquivo | Papel | No app mobile (React Native / Expo) |
|---|---|---|
| `engine.js` | custo de produção, taxas por canal, preço "por dentro", arredondamento, leitura de G-code | reaproveita igual (`require('./engine')`) |
| `presets.js` | impressoras, materiais, Shopee e Mercado Livre 2026, padrões da oficina | reaproveita igual |
| `app.js` | tela; `Store` usa localStorage | trocar `Store` por AsyncStorage e refazer as telas |
| `sw.js`, `manifest.webmanifest`, `icon.svg` | instalação como app (PWA) e uso offline | — |

## Rodar
```bash
npm start      # serve em http://localhost:5173
npm test       # testes do motor e da sincronização (node --test)
```

## Como o custo é calculado (por peça)
- Material = g × (1 + perda) × R$/kg ÷ 1000 (purga/torre somada ao 1º material)
- Energia = W médio ÷ 1000 × horas × R$/kWh
- Pagamento da máquina = valor investido ÷ (meses para pagar × horas de uso por mês) × horas
- Manutenção = R$/h × horas
- Custos fixos = soma mensal ÷ horas de máquina no mês × horas
- Falhas = (soma acima) × f ÷ (1 − f) — não incide sobre mão de obra
- Mão de obra = (preparo + pós) min ÷ 60 × R$/h
- ÷ peças por impressão, + acabamento + embalagem + extras

## Preços
- Varejo/atacado/lojista: custo ÷ (1 − margem − imposto − taxa do cartão), ou custo × markup.
- Marketplaces: menor preço em que, após comissão, taxa fixa da faixa, envio e imposto, você recebe o mesmo
  líquido da venda direta (ou atinge a margem própria do canal). O solver testa todas as faixas, então lida com
  os "degraus" (ex.: Shopee em R$ 80, ML em R$ 79) e com o arredondamento (,90 / ,99).

## Taxas usadas (dez/2026 — conferir no painel do vendedor)
**Shopee** (desde 01/10/2026; frete grátis obrigatório incluso, sem teto):
abaixo de R$ 9: 20% + metade do preço · R$ 9–79,99: 20% + R$ 4,50 · R$ 80–99,99: 14% + R$ 16 ·
R$ 100–199,99: 14% + R$ 20 · R$ 200+: 14% + R$ 26. CPF com +450 pedidos/90 dias: +R$ 3/item. Campanha de Destaque: +2,5%.
Fontes: yav.com.br, truesail.com.br, calculalucro.com.br, ecommercenapratica.com.

**Mercado Livre**: Clássico 10–14%, Premium 15–19% (padrão 14%/19%). Full/Coleta/Agência: custo de envio por
peso × faixa de preço (reputação verde; abaixo de R$ 19 limitado à metade do preço). Flex: R$ 6,25 / 6,65 / 7,75 abaixo de R$ 79.
Fontes: hunterhub.com.br, milewa.com.br, gestorshop.com.br, sobraquanto.com.br. As páginas oficiais não puderam ser lidas
automaticamente; os números vêm desses sites, que as reproduzem.

**Referências de custo**: potência média (wiki Bambu via filamino, fórum Bambu, Igor's Lab), tarifa ANEEL ~R$ 0,80 sem
impostos → ~R$ 1,05 com impostos, DAS MEI 2026 R$ 82,05, manutenção ~R$ 0,40/h (Cursa), falha 3–10%.

## Próximos passos sugeridos
- App: Expo + React Native reaproveitando `engine.js` e `presets.js`.
- Login e sincronização (Supabase/Firebase) para usar em vários aparelhos.
- Leitura de `.3mf` (Bambu) com JSZip; orçamento em PDF; Amazon/Magalu/Elo7; Simples Nacional por faixa (RBT12).

## Login e sincronização (Firebase)
- Projeto Firebase: `m3d-calc` (plano gratuito Spark). Site: https://m3d-calc.web.app
- `cloud.js`: login com Google e Firestore. Sem login, tudo fica só no aparelho e nunca sobe para a conta.
- Ao entrar, os dados da conta substituem os do aparelho. Conta nova começa com a oficina padrão e sem produtos.
- Dados: `users/{uid}` guarda as configurações da oficina; `users/{uid}/products/{id}` guarda os produtos.
- `firestore.rules`: cada pessoa só lê e escreve os próprios dados; todo o resto é bloqueado.
- A chave `apiKey` em `cloud.js` é pública por design do Firebase; quem protege os dados são as regras.

Publicar (precisa do Firebase CLI e de login na conta dona do projeto):
```bash
npx firebase-tools deploy --only hosting,firestore
```
