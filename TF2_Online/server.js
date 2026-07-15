const http = require('http');
const WebSocket = require('ws');

// Создаем обычный HTTP сервер
const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('TF2 2D Game Server is Running!');
});

// Настраиваем WebSocket-сервер поверх HTTP
const wss = new WebSocket.Server({ server });

// Хранилище подключенных игроков
const players = {};
let nextId = 1;

// При подключении нового клиента
wss.on('connection', (ws) => {
    const playerId = nextId++;
    
    // Автоматически распределяем по командам: RED или BLU
    const redCount = Object.values(players).filter(p => p.team === 'RED').length;
    const bluCount = Object.values(players).filter(p => p.team === 'BLU').length;
    const assignedTeam = redCount <= bluCount ? 'RED' : 'BLU';

    console.log(`[Подключение] Игрок #${playerId} зашел в сеть. Назначена команда: ${assignedTeam}`);

    // Ожидаем первое сообщение от клиента с его настройками
    ws.on('message', (message) => {
        try {
            const data = JSON.parse(message);

            // Инициализация игрока на сервере при входе в игру
            if (data.type === 'init') {
                const playerNick = data.nickname ? data.nickname.trim() : `Игрок ${playerId}`;
                
                players[playerId] = {
                    id: playerId,
                    ws: ws,
                    team: assignedTeam,
                    className: data.className || 'SOLDIER',
                    nickname: playerNick,
                    x: assignedTeam === 'RED' ? 150 : 750,
                    y: 250,
                    dir: assignedTeam === 'RED' ? 1 : -1,
                    hp: 100, // Базовое здоровье (клиент сам обновит под свой класс)
                    activeSlot: 0
                };

                // 1. Отправляем вошедшему игроку его данные
                ws.send(JSON.stringify({
                    type: 'welcome',
                    id: playerId,
                    team: assignedTeam
                }));

                // 2. Спавним нового игрока у всех КРОМЕ него самого
                broadcast({
                    type: 'spawn',
                    id: playerId,
                    team: assignedTeam,
                    className: data.className,
                    nickname: playerNick
                }, playerId);

                // 3. Отправляем новому игроку инфу обо всех, кто УЖЕ играет на сервере
                Object.values(players).forEach(otherPlayer => {
                    if (otherPlayer.id !== playerId) {
                        ws.send(JSON.stringify({
                            type: 'spawn',
                            id: otherPlayer.id,
                            team: otherPlayer.team,
                            className: otherPlayer.className,
                            nickname: otherPlayer.nickname
                        }));
                    }
                });
            }

            // Обработка перемещения и изменения состояния персонажа
            if (data.type === 'state') {
                const p = players[playerId];
                if (p) {
                    p.x = data.x;
                    p.y = data.y;
                    p.dir = data.dir;
                    p.hp = data.hp;
                    p.activeSlot = data.activeSlot;

                    // Рассылаем новые координаты всем остальным игрокам
                    broadcast({
                        type: 'state',
                        id: playerId,
                        x: p.x,
                        y: p.y,
                        dir: p.dir,
                        hp: p.hp,
                        activeSlot: p.activeSlot
                    }, playerId);
                }
            }

            // Обработка выстрела (снаряда)
            if (data.type === 'shoot') {
                // Пересылаем снаряд всем остальным, чтобы они его нарисовали у себя
                broadcast({
                    type: 'shoot',
                    proj: data.proj
                }, playerId);
            }

            // Обработка попадания во врага
            if (data.type === 'hit') {
                // Рассылаем всем информацию о попадании, уроне и критах
                broadcast({
                    type: 'hit',
                    targetId: data.targetId,
                    damage: data.damage,
                    isCrit: data.isCrit
                });
            }

        } catch (err) {
            console.error('[Ошибка обработки сообщения]:', err);
        }
    });

    // Обработка отключения игрока
    ws.on('close', () => {
        console.log(`[Отключение] Игрок #${playerId} вышел из игры.`);
        delete players[playerId];
        
        // Сообщаем всем оставшимся игрокам, чтобы они удалили персонажа с экрана
        broadcast({
            type: 'leave',
            id: playerId
        });
    });

    ws.on('error', (error) => {
        console.error(`[Ошибка на сокете игрока #${playerId}]:`, error);
    });
});

// Функция для отправки сообщения всем подключенным игрокам
// (если указан параметр excludeId, то этому игроку сообщение не отправится)
function broadcast(data, excludeId = null) {
    const messageStr = JSON.stringify(data);
    Object.values(players).forEach(player => {
        if (player.id !== excludeId && player.ws.readyState === WebSocket.OPEN) {
            player.ws.send(messageStr);
        }
    });
}

// Умный выбор порта: берем тот, который даст хостинг Render, или 8080 для ПК
const PORT = process.env.PORT || 8080;

server.listen(PORT, () => {
    console.log(`=========================================`);
    console.log(` TF2 2D МУЛЬТИПЛЕЕРНЫЙ СЕРВЕР ЗАПУЩЕН!`);
    console.log(` Порт работы: ${PORT}`);
    console.log(`=========================================`);
});