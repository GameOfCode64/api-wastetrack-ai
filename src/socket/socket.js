export const initSocket = (io) => {
  io.on("connection", (socket) => {
    console.log(`Socket connected: ${socket.id}`);

    // Driver joins their room
    socket.on("driver:join", (driverId) => {
      socket.join(`driver:${driverId}`);
      console.log(`Driver ${driverId} joined`);
    });

    // Citizen joins their room
    socket.on("citizen:join", (citizenId) => {
      socket.join(`citizen:${citizenId}`);
    });

    // Monitor joins monitor room
    socket.on("monitor:join", () => {
      socket.join("monitors");
      console.log("Monitor joined");
    });

    // Driver sends live location
    socket.on("truck:location", (data) => {
      // data = { truckId, driverId, latitude, longitude }
      // Broadcast to all monitors
      io.to("monitors").emit("truck:locationUpdate", {
        ...data,
        timestamp: new Date(),
      });
    });

    socket.on("disconnect", () => {
      console.log(`Socket disconnected: ${socket.id}`);
    });
  });
};
