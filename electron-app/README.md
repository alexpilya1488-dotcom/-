# Game (Electron)

Обёртка над `game.html` в виде настольного приложения на Electron.

## Разработка

```
npm install
npm start
```

## Сборка Windows .exe

```
npm install
npm run build-win
```

Результат появится в `dist/Game-win32-x64/Game.exe` (готовая
портативная сборка — просто скопировать всю папку `Game-win32-x64`
на Windows-машину и запустить `Game.exe`, установка не требуется).

Скрипт `build-win.js` качает официальный прекомпилированный бинарник
Electron для win32/x64 и переименовывает `electron.exe` в `Game.exe`
без изменения PE-метаданных (это позволяет собрать exe на Linux без
Wine — если понадобится изменить иконку/версию файла через
`electron-packager`, потребуется `wine64`).
