import unittest

from server import app, player_rooms, rooms, socketio, state_lock


class GameServerTests(unittest.TestCase):
    def setUp(self):
        app.config["TESTING"] = True
        with state_lock:
            rooms.clear()
            player_rooms.clear()
        self.clients = []

    def tearDown(self):
        for client in self.clients:
            if client.is_connected():
                client.disconnect()

    def connect_player(self, room_code, name):
        client = socketio.test_client(app, flask_test_client=app.test_client())
        self.clients.append(client)
        result = client.emit(
            "join_table",
            {"roomCode": room_code, "name": name},
            callback=True,
        )
        return client, result

    @staticmethod
    def event_payload(client, event_name):
        event = next(
            event for event in client.get_received() if event["name"] == event_name
        )
        return event["args"][0]

    def test_map_endpoint_returns_shared_tiles_and_walls(self):
        response = app.test_client().get("/api/map")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json["matrix"]), 19)
        self.assertEqual(len(response.json["matrix"][0]), 26)
        self.assertTrue(response.json["walls"])

    def test_players_receive_shared_moves_and_disconnect_updates(self):
        alice, alice_join = self.connect_player("table1", "Alice")
        self.assertTrue(alice_join["ok"])
        self.assertEqual(len(self.event_payload(alice, "state")["players"]), 1)

        bob, bob_join = self.connect_player("TABLE1", "Bob")
        self.assertTrue(bob_join["ok"])

        alice_state = self.event_payload(alice, "state")
        bob_state = self.event_payload(bob, "state")
        self.assertEqual(len(alice_state["players"]), 2)
        self.assertEqual(alice_state, bob_state)

        alice.emit("move", {"row": 8, "col": 0})
        alice_state = self.event_payload(alice, "state")
        bob_state = self.event_payload(bob, "state")
        self.assertEqual(alice_state, bob_state)
        alice_position = next(
            player
            for player in alice_state["players"]
            if player["id"] == alice_join["selfId"]
        )
        self.assertEqual((alice_position["row"], alice_position["col"]), (8, 0))

        alice.disconnect()
        self.assertEqual(len(self.event_payload(bob, "state")["players"]), 1)
        bob.disconnect()
        self.assertFalse(rooms)
        self.assertFalse(player_rooms)

    def test_invalid_moves_are_rejected_without_changing_state(self):
        alice, _ = self.connect_player("table2", "Alice")
        bob, _ = self.connect_player("TABLE2", "Bob")
        self.event_payload(alice, "state")
        self.event_payload(bob, "state")

        alice.emit("move", {"row": 8, "col": 0})
        self.event_payload(alice, "state")
        self.event_payload(bob, "state")
        alice.emit("move", {"row": 8, "col": 1})
        self.assertIn("aisles", self.event_payload(alice, "game_error")["message"])

        alice.emit("move", {"row": 9, "col": 0})
        self.event_payload(alice, "state")
        self.event_payload(bob, "state")
        alice.emit("move", {"row": 9, "col": 1})
        self.assertIn("occupied", self.event_payload(alice, "game_error")["message"])

    def test_invalid_room_code_is_rejected(self):
        client = socketio.test_client(app, flask_test_client=app.test_client())
        self.clients.append(client)

        result = client.emit(
            "join_table",
            {"roomCode": "not valid", "name": "Alice"},
            callback=True,
        )

        self.assertFalse(result["ok"])
        self.assertIn("Table codes", result["message"])
        self.assertFalse(rooms)


if __name__ == "__main__":
    unittest.main()
