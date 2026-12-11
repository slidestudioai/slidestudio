"""v96: «Bu akkauntda AI hali javob yozyapti» for minutes. A reload / new chat during an answer left the old turn
running «detached» (for resume) and holding the account; the new page could not stop it. Messages typed while
the turn waited for the browser (pictures to look at) were read and thrown away."""
import asyncio

import pytest

main = pytest.importorskip("main")


class OldWS:
    def __init__(self, detached):
        self.detached = detached
        self.cancel_rid = None


@pytest.fixture(autouse=True)
def _clean():
    main._AI_INFLIGHT.clear()
    main._TURN_WS.clear()
    yield
    main._AI_INFLIGHT.clear()
    main._TURN_WS.clear()


def _run_turn_until_stopped(uid, old):
    """The old turn: it stops at its next step once cancel_rid is set, and gives the account back."""
    async def turn():
        while old.cancel_rid is None:
            await asyncio.sleep(0.05)
        await asyncio.sleep(0.2)
        main._ai_inflight_release(uid)
    return turn()


def test_a_turn_whose_page_is_gone_is_stopped_and_the_new_one_runs():
    uid, old = "u-take-1", OldWS(detached=True)
    main._AI_INFLIGHT[uid] = 1
    main._TURN_WS[uid] = old

    async def go():
        t = asyncio.ensure_future(_run_turn_until_stopped(uid, old))
        ok = await main._ai_turn_take_over(uid, "deepseek-chat", object(), force=False)
        await t
        return ok
    assert asyncio.run(go()) is True
    assert old.cancel_rid == "*"
    assert main._AI_INFLIGHT.get(uid) == 1             # the new turn holds the account now


def test_a_live_turn_in_another_tab_is_stopped_only_when_the_user_asks():
    uid, old = "u-take-2", OldWS(detached=False)
    main._AI_INFLIGHT[uid] = 1
    main._TURN_WS[uid] = old
    assert asyncio.run(main._ai_turn_take_over(uid, "deepseek-chat", object(), force=False)) is False
    assert old.cancel_rid is None

    async def go():
        t = asyncio.ensure_future(_run_turn_until_stopped(uid, old))
        ok = await main._ai_turn_take_over(uid, "deepseek-chat", object(), force=True)    # «Qayta urinish»
        await t
        return ok
    assert asyncio.run(go()) is True and old.cancel_rid == "*"


def test_a_prompt_sent_while_the_turn_waits_for_pictures_is_not_lost(monkeypatch):
    class Raw:
        def __init__(self):
            self.q = ['{"prompt":"yangi so\'rov"}', '{"type":"vision_capture","id":"vabc","images":[{"key":"slide:1"}]}']
            self.sent = []

        async def send_json(self, d, *a, **k):
            self.sent.append(d)

        async def receive_text(self):
            if self.q:
                return self.q.pop(0)
            await asyncio.sleep(10)

    ws = main._DetachableWS(Raw())
    monkeypatch.setattr(main.secrets, "token_hex", lambda n: "abc")

    async def go():
        got = await main._vision_capture_from_browser(ws, ["slide:1"], timeout=1.0)
        ws.flush_later()
        nxt = await ws.receive_text()
        return got, nxt
    got, nxt = asyncio.run(go())
    assert got == [{"key": "slide:1"}]                 # the pictures arrived
    assert '"prompt"' in nxt and "yangi" in nxt         # and the prompt typed meanwhile is handled next (before: lost)
