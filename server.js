// server.js
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const { v4: uuid } = require("uuid");
const cors = require("cors");

const app = express();
app.use(cors());
app.use(express.static("public"));

const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

// Structure:
// rooms = {
//   roomCode: {
//     admin: socketId,
//     participants: [socketId, socketId]
//   }
// }
let rooms = {};

io.on("connection", (socket) => {
  console.log("User connected:", socket.id);

  // ------------------------
  // CREATE ROOM (ADMIN)
  // ------------------------
  socket.on("create_room", () => {
    const roomCode = uuid().split("-")[0]; // short room code

    rooms[roomCode] = {
      admin: socket.id,
      participants: []
    };

    socket.join(roomCode);

    console.log("Room created:", roomCode);

    socket.emit("room_created", roomCode);
  });

  // ------------------------
  // JOIN ROOM (VIEWERS)
  // ------------------------
  socket.on("join_room", (roomCode) => {
    if (!rooms[roomCode]) {
      socket.emit("room_error", "Room does not exist");
      return;
    }

    rooms[roomCode].participants.push(socket.id);

    socket.join(roomCode);

    console.log(`User ${socket.id} joined room ${roomCode}`);

    socket.emit("room_joined", roomCode);

    // notify admin someone joined
    io.to(rooms[roomCode].admin).emit("viewer_joined", socket.id);
  });

  // ------------------------
  // WEBRTC SIGNALING
  // ------------------------

  // admin sends offer → specific viewer
  socket.on("send_offer", ({ viewerId, offer, adminId }) => {
    if (!viewerId || !offer || !adminId) return;

    io.to(viewerId).emit("receive_offer", {
      offer,
      adminId
    });
  });

  // viewer sends answer → specific admin
  socket.on("send_answer", ({ adminId, answer, viewerId }) => {
    if (!adminId || !answer) return;

    io.to(adminId).emit("receive_answer", {
      viewerId: viewerId || socket.id,
      answer
    });
  });

  // ICE candidates relayed by target socket ID
  socket.on("ice_candidate", ({ target, candidate }) => {
    if (!target || !candidate) return;
    io.to(target).emit("ice_candidate", { candidate, from: socket.id });
  });

  // ------------------------
  // DISCONNECT CLEANUP
  // ------------------------
  socket.on("disconnect", () => {
    console.log("User disconnected:", socket.id);

    for (const roomCode in rooms) {
      const room = rooms[roomCode];

      // If admin disconnects → close room
      if (room.admin === socket.id) {
        io.to(roomCode).emit("room_closed");
        delete rooms[roomCode];
        console.log("Room closed:", roomCode);
        return;
      }

      // Remove viewer if they disconnect
      room.participants = room.participants.filter((id) => id !== socket.id);
    }
  });
});

server.listen(3000, () => {
  console.log("Server running on port 3000");
});
