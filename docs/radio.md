# Rádio ao vivo

A API transmite uma programação só: quem liga o som do site entra na música que já está tocando.

| Peça | Arquivo |
|---|---|
| Transmissão e programação | `src/services/radioStation.ts` |
| Regras do admin e limite de ouvintes | `src/services/radioService.ts` |
| Corte, volume e conversão (ffmpeg) | `src/services/trackCutter.ts` |
| Armazém de objetos (S3) | `src/services/radioStore.ts` |
| Rotas | `src/controllers/radioController.ts`, `src/docs/paths/radio.yaml` |

## Como funciona

- A programação anda pelo relógio, com ou sem ouvintes. O áudio só é buscado no armazém enquanto alguém ouve.
- Cada rodada toca todas as músicas em ordem sorteada, sem repetir artista em seguida quando dá.
- O ouvinte recebe 5 segundos de folga para a rede oscilar sem engasgo. `GET /radio/now` já desconta esse atraso.
- Todo trecho tem o mesmo formato (MP3, 128 kbps constantes, 44,1 kHz, estéreo, sem cabeçalho): é o que permite emendar um no outro. Não grave no armazém um arquivo que não passou por `cutTrack`.
- O estado fica na memória: a API precisa rodar em **uma instância só**. Reiniciar começa outra programação, e o site sintoniza de novo sozinho.
- Limites: 100 ouvintes ao todo e 5 por endereço. Cada ouvinte usa 128 kbps, cerca de 58 MB por hora.

## Armazém

Bucket `radio`: `catalog.json` (no ar ou não, e a lista) e `tracks/<id>.mp3`. Variáveis `RADIO_S3_*` no `.env.example`. Sem elas, `/radio/now` responde fora do ar e o admin responde 503.

## Carga em lote

```
bun run radio:import lista.json
```

`lista.json`: `[{ "file": "C:/...mp3", "title": "...", "artist": "...", "start": 60 }]`; `start` é opcional. Pula as repetidas. A API relê a lista quando a tela da rádio é aberta no admin.

## Testes

`bun test ./src/services/radio.test.ts`, com relógio e armazém de mentira.
