const makeWASocket = require("@whiskeysockets/baileys").default;
const { useMultiFileAuthState, fetchLatestBaileysVersion } = require("@whiskeysockets/baileys");
const pino = require("pino");
const qrcode = require("qrcode-terminal");
const fs = require("fs-extra");

// ===== DB =====
if(!fs.existsSync('./db.json')){
    fs.writeFileSync('./db.json', JSON.stringify({users:{}, sfide:{}}));
}
let db = JSON.parse(fs.readFileSync('./db.json'));
const saveDb = () => fs.writeFileSync('./db.json', JSON.stringify(db,null,2));

// ===== CONFIG =====
const badWords = ["porn","xxx","gore","sex"];
const insulti = ["stupido","idiota","coglione","stronzo","merda"];
const spam = {};

// ===== FUN =====
const quotes = ["Non mollare 💪","Sei forte 🔥","Mai arrendersi"];
const memes = [
"https://i.imgflip.com/1bij.jpg",
"https://i.imgflip.com/30b1gx.jpg"
];

// ===== TEXT =====
function getText(msg){
    return msg.message?.conversation ||
    msg.message?.extendedTextMessage?.text ||
    msg.message?.imageMessage?.caption || "";
}

// ===== BOT =====
async function startBot(){
    const { state, saveCreds } = await useMultiFileAuthState("auth");
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
        version,
        logger: pino({level:"silent"}),
        auth: state
    });

    sock.ev.on("creds.update", saveCreds);

    sock.ev.on("messages.upsert", async ({messages})=>{
        try{
        const msg = messages[0];
        if(!msg.message) return;

        const jid = msg.key.remoteJid;
        const sender = msg.key.participant || jid;
        const body = getText(msg).toLowerCase();

        if(!db.users[sender]){
            db.users[sender]={muted:false,warns:0,money:200,lastDaily:0};
        }

        const isGroup = jid.endsWith("@g.us");

        let isAdmin = false;
        let metadata;

        if(isGroup){
            metadata = await sock.groupMetadata(jid);
            const admins = metadata.participants.filter(p=>p.admin).map(p=>p.id);
            isAdmin = admins.includes(sender);
        }

        // ===== MUTE =====
        if(db.users[sender].muted){
            await sock.sendMessage(jid,{ delete: msg.key });
            return;
        }

        // ===== SPAM =====
        if(!spam[sender]) spam[sender]=0;
        spam[sender]++;
        if(spam[sender] > 5){
            await sock.sendMessage(jid,{ delete: msg.key });
            return;
        }
        setTimeout(()=>spam[sender]=0,5000);

        // ===== INSULTI =====
        if(insulti.some(w=>body.includes(w))){
            if(isAdmin) return;

            db.users[sender].warns++;
            await sock.sendMessage(jid,{ delete: msg.key });

            if(db.users[sender].warns >= 3){
                await sock.groupRemove(jid,[sender]);
                db.users[sender].warns=0;
                saveDb();
                return;
            }

            saveDb();
            return sock.sendMessage(jid,{text:`⚠ Warn ${db.users[sender].warns}/3`});
        }

        const args = body.split(" ");
        const cmd = args[0];
        const target = msg.message?.extendedTextMessage?.contextInfo?.participant;

        // ===== MENU =====
        if(cmd === ".menu"){
            return sock.sendMessage(jid,{text:`🔥 BOT DANGER 🔥

💻 BASE:
.menu .ping

🛡️ ADMIN:
.muta .smuta .warn .kick

💰 ECONOMY:
.bal .daily .work

🎰 SCOMMESSE:
.bet 100

⚔️ DUELLI:
.sfida @utente 100
.accetta

🏆 CLASSIFICA:
.top

🎮 GIOCHI:
.dado .rps .slot

✨ FUN:
.meme .quote .chat .tag`});
        }

        if(cmd === ".ping") return sock.sendMessage(jid,{text:"🏓 Pong!"});

        // ===== ECONOMY =====
        if(cmd === ".bal"){
            return sock.sendMessage(jid,{text:`💰 ${db.users[sender].money}`});
        }

        if(cmd === ".daily"){
            const now = Date.now();
            if(now - db.users[sender].lastDaily < 86400000){
                return sock.sendMessage(jid,{text:"⏳ Torna domani"});
            }
            db.users[sender].money += 200;
            db.users[sender].lastDaily = now;
            saveDb();
            return sock.sendMessage(jid,{text:"💰 +200"});
        }

        if(cmd === ".work"){
            const g = Math.floor(Math.random()*100)+50;
            db.users[sender].money += g;
            saveDb();
            return sock.sendMessage(jid,{text:`💼 +${g}`});
        }

        // ===== BET =====
        if(cmd === ".bet"){
            let amount = parseInt(args[1]);
            if(!amount || amount <= 0) return;

            if(db.users[sender].money < amount){
                return sock.sendMessage(jid,{text:"❌ Non hai soldi"});
            }

            let win = Math.random() < 0.5;

            if(win){
                db.users[sender].money += amount;
                saveDb();
                return sock.sendMessage(jid,{text:`🎉 Hai vinto +${amount}`});
            }else{
                db.users[sender].money -= amount;
                saveDb();
                return sock.sendMessage(jid,{text:`💀 Hai perso -${amount}`});
            }
        }

        // ===== SFIDA =====
        if(cmd === ".sfida"){
            let user = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0];
            let amount = parseInt(args[2]);

            if(!user || !amount) return;

            db.sfide[user] = {from: sender, amount: amount};
            saveDb();

            return sock.sendMessage(jid,{text:`⚔️ Sfida inviata per ${amount}. Usa .accetta`});
        }

        if(cmd === ".accetta"){
            if(!db.sfide[sender]) return;

            let {from, amount} = db.sfide[sender];

            let win = Math.random() < 0.5;

            if(win){
                db.users[sender].money += amount;
                db.users[from].money -= amount;
                msgTxt = "🏆 Hai vinto!";
            }else{
                db.users[sender].money -= amount;
                db.users[from].money += amount;
                msgTxt = "💀 Hai perso!";
            }

            delete db.sfide[sender];
            saveDb();

            return sock.sendMessage(jid,{text:msgTxt});
        }

        // ===== CLASSIFICA =====
        if(cmd === ".top"){
            let top = Object.entries(db.users)
                .sort((a,b)=>b[1].money - a[1].money)
                .slice(0,5);

            let text = "🏆 TOP:\n";
            top.forEach((u,i)=>{
                text += `${i+1}. ${u[1].money}\n`;
            });

            return sock.sendMessage(jid,{text});
        }

        // ===== GIOCHI =====
        if(cmd === ".dado") return sock.sendMessage(jid,{text:"🎲 "+(Math.floor(Math.random()*6)+1)});
        if(cmd === ".rps"){
            const s=["sasso","carta","forbice"];
            return sock.sendMessage(jid,{text:s[Math.floor(Math.random()*3)]});
        }
        if(cmd === ".slot"){
            const s=["🍒","🍋","💎"];
            return sock.sendMessage(jid,{text:`🎰 ${s[Math.floor(Math.random()*3)]} ${s[Math.floor(Math.random()*3)]} ${s[Math.floor(Math.random()*3)]}`});
        }

        // ===== FUN =====
        if(cmd === ".meme"){
            return sock.sendMessage(jid,{image:{url:memes[Math.floor(Math.random()*memes.length)]}});
        }
        if(cmd === ".quote"){
            return sock.sendMessage(jid,{text:quotes[Math.floor(Math.random()*quotes.length)]});
        }
        if(cmd === ".chat"){
            return sock.sendMessage(jid,{text:"😎 Ok"});
        }

        if(cmd === ".tag"){
            if(!isGroup) return;
            const members = metadata.participants.map(p=>p.id);
            return sock.sendMessage(jid,{text:"📢",mentions:members});
        }

        // ===== ADMIN =====
        if([".muta",".smuta",".warn",".kick"].includes(cmd) && !isAdmin){
            return sock.sendMessage(jid,{text:"❌ Solo admin"});
        }

        if(cmd === ".muta"){
            db.users[target].muted=true;
            saveDb();
            return sock.sendMessage(jid,{text:"🔇 Mutato"});
        }

        if(cmd === ".smuta"){
            db.users[target].muted=false;
            saveDb();
            return sock.sendMessage(jid,{text:"🔊 Smutato"});
        }

        if(cmd === ".warn"){
            db.users[target].warns++;
            if(db.users[target].warns>=3){
                await sock.groupRemove(jid,[target]);
                db.users[target].warns=0;
            }
            saveDb();
            return sock.sendMessage(jid,{text:"⚠ Warn"});
        }

        if(cmd === ".kick"){
            try{
                let user = target || msg.message?.extendedTextMessage?.contextInfo?.mentionedJid?.[0];
                if(!user) return;

                await sock.groupRemove(jid,[user]);
                return sock.sendMessage(jid,{text:"⛔ Kick"});
            }catch(e){
                return sock.sendMessage(jid,{text:"❌ Errore"});
            }
        }

        }catch(e){
            console.log(e);
        }
    });

    sock.ev.on("connection.update",({connection,qr})=>{
        if(qr) qrcode.generate(qr,{small:true});
        if(connection==="open") console.log("ONLINE");
        if(connection==="close") setTimeout(startBot,5000);
    });
}

startBot();