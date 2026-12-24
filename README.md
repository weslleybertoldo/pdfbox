# PDFBox

App Android **100% offline** de manipulação de PDF: visualizador, conversões, compressão, organização de páginas e digitalização — tudo processado no dispositivo, sem upload de arquivos para nenhum servidor.

## Funcionalidades

- **Viewer de PDF/Word/Planilhas/imagem** com zoom, modo livro, anotações, editor de Word, **editor completo de planilhas estilo Google Sheets Mobile** (`.xlsx`, `.xls`, `.csv`, criar do zero, fórmulas PT-BR/EN ao vivo com HyperFormula, múltiplas abas, formatação preservada em `.xlsx`, ordenação, filtros, congelamento, mesclagem e desfazer/refazer) e **pesquisa de texto** (sem acento/caixa, com destaque e navegação entre ocorrências — PDF, Word e Planilhas). Barra inferior: pesquisar · funções · salvar · compartilhar · histórico.
- **Remover senha**: gera uma cópia do PDF sem criptografia (qpdf em WebAssembly, offline); disponível na Home, no bloco de funções do viewer e no próprio dialog de senha ao abrir um PDF protegido.
- **Conversões** (todas offline, no próprio device):
  - PDF → Imagem (PNG/JPG)
  - PDF → Word (docx)
  - Imagem → PDF
  - Imagem → Word (OCR)
  - Word (docx) → PDF / Imagem
  - HTML → PDF / Imagem
  - Excel (`.xlsx`, `.xls`, `.csv`) → PDF / Imagem
- **Compressão**: PDF, imagem e vídeo.
- **Organização de páginas**: juntar (merge), dividir (split) e remover páginas de um PDF.
- **Digitalizar (scan)**: captura via câmera com filtros de imagem (realce de documento) e exportação para PDF.
- **Atualização in-app**: o app verifica a última release no GitHub e oferece baixar/instalar a atualização direto pela UI, sem precisar de loja de apps.

## Stack

- **Capacitor 8** + **Vite** + **React 19** + **TypeScript**
- Processamento offline no cliente:
  - `pdfjs-dist` (renderização de PDF)
  - `pdf-lib` (manipulação de PDF: merge/split/remove/compress)
  - `@neslinesli93/qpdf-wasm` (qpdf em WebAssembly: remover senha/criptografia)
  - `docx` + `mammoth` (geração/leitura de Word)
  - `exceljs` + `xlsx` (SheetJS) + `hyperformula` 3.5.0 (planilhas `.xlsx`/`.xls`/`.csv`, estilos e motor de fórmulas offline)
  - `tesseract.js` (OCR)
  - `browser-image-compression` / `html2canvas` (imagem e HTML)
- Plugins nativos Android (Capacitor, Java):
  - `MediaSaverPlugin` — salvar arquivos gerados na galeria/armazenamento
  - `VideoCompressorPlugin` — compressão de vídeo nativa
  - `ApkInstallerPlugin` — download + instalação do APK de atualização

## Como buildar

```bash
npm install
npm run build
npx cap sync android
```

Build de release do APK (assinado):

```bash
cd android
ANDROID_HOME=/caminho/para/android-sdk JAVA_HOME=/caminho/para/jdk21 \
  ./gradlew :app:assembleRelease
```

O APK final fica em `android/app/build/outputs/apk/release/app-release.apk`.

### Assinatura (keystore)

O build de release exige `android/key.properties` (**não versionado**, listado no
`android/.gitignore`) apontando para um keystore local, por exemplo `~/keystores/pdfbox.keystore`:

```properties
storeFile=/home/USUARIO/keystores/pdfbox.keystore
storePassword=...
keyAlias=...
keyPassword=...
```

Sem esse arquivo, `assembleRelease` gera um APK não assinado.

## Como fazer uma release

1. Bump de versão no `package.json` (ex.: `npm version patch --no-git-tag-version`).
2. Rebuild (`npm run build && npx cap sync android`) e gerar o APK release (comando acima).
3. Publicar a release no GitHub, com o APK como asset:
   ```bash
   gh release create vX.Y.Z android/app/build/outputs/apk/release/app-release.apk#pdfbox-vX.Y.Z.apk \
     --title "PDFBox vX.Y.Z" --notes "..."
   ```
4. O app instalado detecta a nova tag (`vX.Y.Z` > versão atual) via API do GitHub e oferece
   o update in-app (download com barra de progresso + instalador do Android).

## Build pra Google Play (AAB)

A versão da loja é o mesmo app, com duas diferenças exigidas pela política do Google Play
(app da loja não pode baixar e instalar APK por conta própria):

- web assets gerados com `VITE_DISTRIBUICAO=play` → sem o banner "Nova versão disponível" e sem o
  botão "Verificar atualizações" no rodapé (a Play cuida das atualizações). Ver `src/lib/distribuicao.ts`.
- build type `playRelease` (mesma assinatura do release) → o manifest de `android/app/src/playRelease/`
  remove a permissão `REQUEST_INSTALL_PACKAGES`.

```bash
JAVA_HOME=/caminho/para/jdk21 ANDROID_HOME=/caminho/para/android-sdk npm run build:aab
```

Saída: `android/app/build/outputs/bundle/playRelease/app-playRelease.aab` (é esse arquivo que sobe no
Play Console). `npm run build:apk:play` gera o APK equivalente pra testar no aparelho. O `versionCode`
segue o `package.json` (1.7.0 → 1007000), então cada envio à loja pede um bump de versão.

O APK das GitHub Releases continua sendo gerado com `assembleRelease`, sem nenhuma mudança.

## Estrutura de pastas

```
src/
  components/   componentes de UI (viewer, grid de páginas, checagem de update, etc.)
  screens/      telas do app (Home, Convert, Merge, SplitRemove, CompressPdf/Image/Video, Scan, Unlock, Viewer)
  lib/          lógica: conversões (lib/convert/*), operações de PDF, OCR, updater, arquivos
  types/        tipagens auxiliares
android/        projeto nativo Capacitor (plugins Java, gradle, manifest)
docs/           specs e planos de desenvolvimento
```

## Licença

O PDFBox é software livre sob a **GNU AGPL v3** (`LICENSE`), desde a v1.9.0 — o
conversor de Word 97-2003 (`.doc` → `.docx`, offline) é o **x2t do ONLYOFFICE**
(AGPL v3), compilado pra WebAssembly pela CryptPad
([onlyoffice-x2t-wasm](https://github.com/cryptpad/onlyoffice-x2t-wasm), versão
`v9.3.2+4`; código do ONLYOFFICE em https://github.com/ONLYOFFICE/core). Os
arquivos `public/x2t/x2t.js` e `public/x2t/x2t.wasm` vêm de
`scripts/fetch-x2t.sh` (sha512 conferido) e a licença deles vai junto no app
(`public/x2t/LICENSE-ONLYOFFICE.txt`). O rodapé do app leva ao código-fonte.

As demais dependências mantêm as próprias licenças (MIT, Apache-2.0, GPL-3.0 no
`hyperformula` 3.5.0, OFL nas fontes de `public/fonts/docx/LICENSES.md`). O `docx-preview` recebe um patch
local (`patches/docx-preview+0.4.1.patch`, aplicado no `postinstall` pelo
`patch-package`): caixas de texto, grupos e imagens VML viram HTML (o `.doc`
antigo convertido usa muito) e a direção de texto `lrTb` volta a ser horizontal.
