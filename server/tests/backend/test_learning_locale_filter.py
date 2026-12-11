"""Tests for locale-based source_taxonomy filtering on learning APIs.

U6 — backend learning APIs filter topics by source_taxonomy based on the
requesting user's language:
  zh-CN  -> "beijing"
  en-US / unknown / None -> "os-taxonomy"
"""


import json

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from apps.backend.app.services.learning.topic_service import (
    locale_to_source_taxonomy,
)
from packages.db.models.learning.progress import LearningProgress
from packages.db.models.learning.topic import LearningCluster, LearningTopic
from tests.backend.conftest import child_login_two_phase

# ── helpers ────────────────────────────────────────────────────────────────────

PIN = ["🐱", "🌟", "🎈", "🐶"]
CHILD_PASSWORD = "ChildPass1"


def _create_child(
    client: TestClient,
    headers: dict,
    username: str = "localechild",
    language: str | None = None,
) -> dict:  # type: ignore[no-any-return]
    """Create a child via the parent API.

    If ``language`` is set, the child's language is updated after creation
    via PUT /api/v1/auth/me/settings.
    """
    resp = client.post(
        "/api/v1/family/children",
        headers=headers,
        json={
            "username": username,
            "password": CHILD_PASSWORD,
            "display_name": "Locale Tester",
            "avatar_color": "#FF5733",
            "pin": PIN,
        },
    )
    assert resp.status_code == 201
    child = resp.json()["data"]

    if language:
        child_token = child_login_two_phase(
            client, username, CHILD_PASSWORD, PIN
        )
        child_headers = {"Authorization": f"Bearer {child_token}"}
        set_resp = client.put(
            "/api/v1/auth/me/settings",
            headers=child_headers,
            json={"language": language},
        )
        assert set_resp.status_code == 200
    return child


def _child_login(client: TestClient, username: str) -> dict:
    token = child_login_two_phase(client, username, CHILD_PASSWORD, PIN)
    return {"Authorization": f"Bearer {token}"}


def _create_topic(
    db: Session,
    topic_key: str,
    source_taxonomy: str = "os-taxonomy",
    name: str = "Topic",
    age_group: str = "mid",
    curriculum_standards_json: str | None = None,
) -> LearningTopic:
    t = LearningTopic(
        topic_key=topic_key,
        topic_type="CONCEPTUAL",
        subject="mathematics",
        domain="Test",
        name=name,
        description="Test topic",
        age_group=age_group,
        source_taxonomy=source_taxonomy,
        evidence_json="[]",
        standards_json="[]",
        curriculum_standards_json=curriculum_standards_json or "[]",
    )
    db.add(t)
    db.flush()
    return t


# ── locale_to_source_taxonomy unit tests ───────────────────────────────────────


def test_locale_zh_cn_maps_to_beijing():
    assert locale_to_source_taxonomy("zh-CN") == "beijing"


def test_locale_en_us_maps_to_os_taxonomy():
    assert locale_to_source_taxonomy("en-US") == "os-taxonomy"


def test_locale_none_maps_to_os_taxonomy():
    assert locale_to_source_taxonomy(None) == "os-taxonomy"


def test_locale_unknown_maps_to_os_taxonomy():
    assert locale_to_source_taxonomy("fr-FR") == "os-taxonomy"
    assert locale_to_source_taxonomy("") == "os-taxonomy"


# ── topic_service.list_topics locale filter ────────────────────────────────────


def test_list_topics_filter_beijing(db: Session):
    _create_topic(db, "beijing_topic", source_taxonomy="beijing")
    _create_topic(db, "os_topic", source_taxonomy="os-taxonomy")
    _create_topic(db, "beijing_topic2", source_taxonomy="beijing")

    from apps.backend.app.services.learning.topic_service import list_topics

    results = list_topics(db, source_taxonomy="beijing")
    assert len(results) == 2
    assert all(t.source_taxonomy == "beijing" for t in results)


def test_list_topics_filter_os_taxonomy(db: Session):
    _create_topic(db, "beijing_topic", source_taxonomy="beijing")
    _create_topic(db, "os_topic", source_taxonomy="os-taxonomy")

    from apps.backend.app.services.learning.topic_service import list_topics

    results = list_topics(db, source_taxonomy="os-taxonomy")
    assert len(results) == 1
    assert results[0].source_taxonomy == "os-taxonomy"


def test_list_topics_deprecated_excluded_regardless_of_locale(db: Session):
    t1 = _create_topic(db, "bj_active", source_taxonomy="beijing")
    t2 = _create_topic(db, "bj_deprecated", source_taxonomy="beijing")
    t2.deprecated = True
    db.flush()

    from apps.backend.app.services.learning.topic_service import list_topics

    results = list_topics(db, source_taxonomy="beijing", deprecated=False)
    assert len(results) == 1
    assert results[0].id == t1.id


def test_list_subjects_locale_filter(db: Session):
    _create_topic(db, "bj_subj", source_taxonomy="beijing")
    _create_topic(db, "os_subj", source_taxonomy="os-taxonomy")
    _create_topic(db, "bj_subj2", source_taxonomy="beijing")

    from apps.backend.app.services.learning.topic_service import list_subjects

    bj_subjects = list_subjects(db, source_taxonomy="beijing")
    assert sum(s["topic_count"] for s in bj_subjects) == 2

    os_subjects = list_subjects(db, source_taxonomy="os-taxonomy")
    assert sum(s["topic_count"] for s in os_subjects) == 1


# ── API-level tests: child endpoints ───────────────────────────────────────────


@pytest.fixture
def zh_child_setup(client, db, auth_headers):
    """zh-CN child with a beijing topic and an os-taxonomy topic."""
    child = _create_child(client, auth_headers, username="zhchild")
    child_headers = _child_login(client, child["username"])
    child_id = int(child["id"])

    bj_topic = _create_topic(db, "zh_bj_topic", source_taxonomy="beijing", name="BJ Topic")
    os_topic = _create_topic(db, "zh_os_topic", source_taxonomy="os-taxonomy", name="OS Topic")

    # Create progress so the child has visible topics
    db.add(LearningProgress(
        child_id=child_id, topic_id=bj_topic.id, mastery_level="learning"
    ))
    db.add(LearningProgress(
        child_id=child_id, topic_id=os_topic.id, mastery_level="learning"
    ))
    db.flush()

    return {
        "child": child,
        "child_headers": child_headers,
        "child_id": child_id,
        "bj_topic": bj_topic,
        "os_topic": os_topic,
    }


def test_child_knowledge_map_locale_filter(client, zh_child_setup):
    """zh-CN child's knowledge map only shows beijing topics."""
    resp = client.get(
        "/api/v1/child/learning/map", headers=zh_child_setup["child_headers"]
    )
    assert resp.status_code in (200, 201)
    data = resp.json()["data"]
    topic_ids = {int(p["topic_id"]) for p in data}
    assert zh_child_setup["bj_topic"].id in topic_ids
    assert zh_child_setup["os_topic"].id not in topic_ids


def test_child_topic_detail_locale_filter(client, zh_child_setup):
    """zh-CN child cannot fetch os-taxonomy topic detail (404)."""
    bj_id = zh_child_setup["bj_topic"].id
    os_id = zh_child_setup["os_topic"].id

    resp_bj = client.get(
        f"/api/v1/child/learning/topics/{bj_id}",
        headers=zh_child_setup["child_headers"],
    )
    assert resp_bj.status_code == 200

    resp_os = client.get(
        f"/api/v1/child/learning/topics/{os_id}",
        headers=zh_child_setup["child_headers"],
    )
    assert resp_os.status_code == 404


def test_child_today_locale_filter(client, zh_child_setup):
    """zh-CN child's today endpoint only shows beijing topics as current."""
    resp = client.get(
        "/api/v1/child/learning/today",
        headers=zh_child_setup["child_headers"],
    )
    assert resp.status_code in (200, 201)
    data = resp.json()["data"]
    if data["current_topic"]:
        assert int(data["current_topic"]["id"]) == zh_child_setup["bj_topic"].id


# ── en-US child: sees os-taxonomy topics ──────────────────────────────────────


@pytest.fixture
def en_child_setup(client, db, auth_headers):
    """en-US child with a beijing topic and an os-taxonomy topic."""
    child = _create_child(
        client, auth_headers, username="enchild", language="en-US"
    )
    child_headers = _child_login(client, child["username"])
    child_id = int(child["id"])

    bj_topic = _create_topic(db, "en_bj_topic", source_taxonomy="beijing", name="BJ Topic EN")
    os_topic = _create_topic(db, "en_os_topic", source_taxonomy="os-taxonomy", name="OS Topic EN")

    db.add(LearningProgress(
        child_id=child_id, topic_id=bj_topic.id, mastery_level="learning"
    ))
    db.add(LearningProgress(
        child_id=child_id, topic_id=os_topic.id, mastery_level="learning"
    ))
    db.flush()

    return {
        "child_headers": child_headers,
        "child_id": child_id,
        "bj_topic": bj_topic,
        "os_topic": os_topic,
    }


def test_topic_index_locale_filter(client, zh_child_setup):
    """zh-CN child's topic index only contains beijing topics."""
    resp = client.get(
        "/api/v1/learning/topics/index", headers=zh_child_setup["child_headers"]
    )
    assert resp.status_code == 200
    payload = resp.json()
    rows = payload.get("data", payload) if isinstance(payload, dict) else payload
    topic_ids = {int(row["id"]) for row in rows}
    assert zh_child_setup["bj_topic"].id in topic_ids
    assert zh_child_setup["os_topic"].id not in topic_ids


def test_child_settings_endpoint_accepts_child_cookie(client, zh_child_setup):
    """PUT /auth/me/settings must update the child account, not a parent account."""
    child_headers = zh_child_setup["child_headers"]
    me_resp = client.get(
        "/api/v1/auth/child/me", headers=child_headers
    )
    assert me_resp.status_code == 200
    assert me_resp.json()["data"]["language"] == "zh-CN"

    resp = client.put(
        "/api/v1/auth/child/me/settings",
        headers=child_headers,
        json={"language": "en-US"},
    )
    assert resp.status_code == 200, resp.text

    me_resp = client.get(
        "/api/v1/auth/child/me", headers=child_headers
    )
    assert me_resp.json()["data"]["language"] == "en-US"

    index_resp = client.get(
        "/api/v1/learning/topics/index", headers=child_headers
    )
    assert index_resp.status_code == 200
    payload = index_resp.json()
    rows = payload.get("data", payload) if isinstance(payload, dict) else payload
    topic_ids = {int(row["id"]) for row in rows}
    assert zh_child_setup["os_topic"].id in topic_ids
    assert zh_child_setup["bj_topic"].id not in topic_ids


def test_topic_index_accepts_explicit_os_taxonomy_for_zh_child(client, zh_child_setup):
    """An explicit taxonomy selector must override the account locale."""
    resp = client.get(
        "/api/v1/learning/topics/index",
        headers=zh_child_setup["child_headers"],
        params={"source_taxonomy": "os-taxonomy"},
    )
    assert resp.status_code == 200
    payload = resp.json()
    rows = payload.get("data", payload) if isinstance(payload, dict) else payload
    topic_ids = {int(row["id"]) for row in rows}
    assert zh_child_setup["os_topic"].id in topic_ids
    assert zh_child_setup["bj_topic"].id not in topic_ids


def test_en_child_topic_index_uses_persisted_child_language(client, en_child_setup):
    """GET /learning/topics/index must follow the child account's stored language."""
    resp = client.get(
        "/api/v1/learning/topics/index", headers=en_child_setup["child_headers"]
    )
    assert resp.status_code == 200
    payload = resp.json()
    rows = payload.get("data", payload) if isinstance(payload, dict) else payload
    topic_ids = {int(row["id"]) for row in rows}
    assert en_child_setup["os_topic"].id in topic_ids
    assert en_child_setup["bj_topic"].id not in topic_ids


def test_en_child_topic_index_ignores_accept_language_header(client, en_child_setup):
    """An UI locale header must not override the persisted taxonomy language."""
    resp = client.get(
        "/api/v1/learning/topics/index",
        headers={**en_child_setup["child_headers"], "Accept-Language": "zh-CN"},
    )
    assert resp.status_code == 200
    payload = resp.json()
    rows = payload.get("data", payload) if isinstance(payload, dict) else payload
    topic_ids = {int(row["id"]) for row in rows}
    assert en_child_setup["os_topic"].id in topic_ids
    assert en_child_setup["bj_topic"].id not in topic_ids


def test_en_child_knowledge_map_shows_os_taxonomy(client, en_child_setup):
    """en-US child's knowledge map shows os-taxonomy topics, not beijing."""
    resp = client.get(
        "/api/v1/child/learning/map",
        headers=en_child_setup["child_headers"],
    )
    assert resp.status_code in (200, 201)
    data = resp.json()["data"]
    topic_ids = {int(p["topic_id"]) for p in data}
    assert en_child_setup["os_topic"].id in topic_ids
    assert en_child_setup["bj_topic"].id not in topic_ids


def test_en_child_topic_detail_rejects_beijing(client, en_child_setup):
    """en-US child cannot fetch beijing topic detail (404)."""
    bj_id = en_child_setup["bj_topic"].id
    os_id = en_child_setup["os_topic"].id

    resp_os = client.get(
        f"/api/v1/child/learning/topics/{os_id}",
        headers=en_child_setup["child_headers"],
    )
    assert resp_os.status_code == 200

    resp_bj = client.get(
        f"/api/v1/child/learning/topics/{bj_id}",
        headers=en_child_setup["child_headers"],
    )
    assert resp_bj.status_code == 404


# ── family (parent) endpoints ──────────────────────────────────────────────────


def test_parent_child_map_locale_filter(client, db, auth_headers):
    """Parent's view of child's knowledge map applies parent's locale filter."""
    # Create child + zh-CN parent (default language)
    child = _create_child(client, auth_headers, username="famchild")
    child_id = int(child["id"])

    bj_topic = _create_topic(db, "fam_bj", source_taxonomy="beijing")
    os_topic = _create_topic(db, "fam_os", source_taxonomy="os-taxonomy")

    db.add(LearningProgress(
        child_id=child_id, topic_id=bj_topic.id, mastery_level="learning"
    ))
    db.add(LearningProgress(
        child_id=child_id, topic_id=os_topic.id, mastery_level="learning"
    ))
    db.flush()

    # Parent (auth_headers) defaults to zh-CN -> sees beijing only
    resp = client.get(
        f"/api/v1/family/learning/children/{child_id}/map",
        headers=auth_headers,
    )
    assert resp.status_code in (200, 201)
    data = resp.json()["data"]
    topic_ids = {int(p["topic_id"]) for p in data}
    assert bj_topic.id in topic_ids
    assert os_topic.id not in topic_ids


def test_parent_child_progress_locale_filter(client, db, auth_headers):
    """Parent's view of child's progress applies parent's locale filter."""
    child = _create_child(client, auth_headers, username="progchild")
    child_id = int(child["id"])

    bj_topic = _create_topic(db, "prog_bj", source_taxonomy="beijing")
    os_topic = _create_topic(db, "prog_os", source_taxonomy="os-taxonomy")

    db.add(LearningProgress(
        child_id=child_id, topic_id=bj_topic.id, mastery_level="learning"
    ))
    db.add(LearningProgress(
        child_id=child_id, topic_id=os_topic.id, mastery_level="learning"
    ))
    db.flush()

    resp = client.get(
        f"/api/v1/family/learning/children/{child_id}/progress",
        headers=auth_headers,
    )
    assert resp.status_code in (200, 201)
    data = resp.json()["data"]
    topic_ids = {int(p["topic_id"]) for p in data}
    assert bj_topic.id in topic_ids
    assert os_topic.id not in topic_ids


def test_parent_topic_detail_locale_filter(client, db, auth_headers):
    """Parent cannot fetch topic from the other taxonomy (404)."""
    bj_topic = _create_topic(db, "pd_bj", source_taxonomy="beijing")
    os_topic = _create_topic(db, "pd_os", source_taxonomy="os-taxonomy")

    # zh-CN parent -> sees beijing only
    resp_bj = client.get(
        f"/api/v1/family/learning/topics/{bj_topic.id}",
        headers=auth_headers,
    )
    assert resp_bj.status_code == 200

    resp_os = client.get(
        f"/api/v1/family/learning/topics/{os_topic.id}",
        headers=auth_headers,
    )
    assert resp_os.status_code == 404


# ── Global (public) learning endpoints ─────────────────────────────────────────


def test_global_topic_index_locale_filter(client, db, auth_headers):
    """Topic index applies locale filter based on authenticated user's language."""
    _create_topic(db, "idx_bj", source_taxonomy="beijing")
    _create_topic(db, "idx_os", source_taxonomy="os-taxonomy")

    # zh-CN user -> only beijing topics
    resp = client.get(
        "/api/v1/learning/topics/index", headers=auth_headers
    )
    assert resp.status_code in (200, 201)
    data = resp.json()["data"]
    bj_topic = db.query(LearningTopic).filter(LearningTopic.topic_key == "idx_bj").first()
    os_topic = db.query(LearningTopic).filter(LearningTopic.topic_key == "idx_os").first()
    topic_ids = {int(t["id"]) for t in data}
    assert bj_topic.id in topic_ids
    assert os_topic.id not in topic_ids


def test_global_list_topics_locale_filter(client, db, auth_headers):
    """GET /learning/topics applies locale filter."""
    _create_topic(db, "lst_bj", source_taxonomy="beijing")
    _create_topic(db, "lst_os", source_taxonomy="os-taxonomy")

    resp = client.get("/api/v1/learning/topics", headers=auth_headers)
    assert resp.status_code in (200, 201)
    data = resp.json()["data"]
    topic_keys = {t["topic_key"] for t in data}
    assert "lst_bj" in topic_keys
    assert "lst_os" not in topic_keys


def test_global_subjects_locale_filter(client, db, auth_headers):
    """GET /learning/subjects counts only topics from user's taxonomy."""
    _create_topic(db, "subj_bj", source_taxonomy="beijing")
    _create_topic(db, "subj_bj2", source_taxonomy="beijing")
    _create_topic(db, "subj_os", source_taxonomy="os-taxonomy")

    resp = client.get("/api/v1/learning/subjects", headers=auth_headers)
    assert resp.status_code in (200, 201)
    data = resp.json()["data"]
    total = sum(s["topic_count"] for s in data)
    assert total == 2  # only beijing topics counted


def test_global_topic_batch_locale_filter(client, db, auth_headers):
    """GET /learning/topics/batch applies locale filter."""
    bj = _create_topic(db, "batch_bj", source_taxonomy="beijing")
    os_ = _create_topic(db, "batch_os", source_taxonomy="os-taxonomy")

    resp = client.get(
        f"/api/v1/learning/topics/batch?ids={bj.id},{os_.id}",
        headers=auth_headers,
    )
    assert resp.status_code in (200, 201)
    data = resp.json()["data"]
    ids = {int(t["id"]) for t in data}
    assert bj.id in ids
    assert os_.id not in ids


# ── Explicit source_taxonomy override ──────────────────────────────────────────


def test_explicit_source_taxonomy_overrides_locale(client, db, auth_headers):
    """Query param source_taxonomy overrides user's language-derived taxonomy."""
    _create_topic(db, "over_bj", source_taxonomy="beijing")
    _create_topic(db, "over_os", source_taxonomy="os-taxonomy")

    # User is zh-CN (beijing) but override to os-taxonomy via query param
    resp = client.get(
        "/api/v1/learning/topics?source_taxonomy=os-taxonomy",
        headers=auth_headers,
    )
    assert resp.status_code in (200, 201)
    data = resp.json()["data"]
    topic_keys = {t["topic_key"] for t in data}
    assert "over_os" in topic_keys
    assert "over_bj" not in topic_keys


# ── U2: resolved curriculum standards on the topic API ─────────────────────────

_RESOLVED_STD = {
    "key": "moe-2022-math:S1.NA.02",
    "name": "义务教育数学课程标准（2022年版）",
    "code": "S1.NA.02",
}
_LEGACY_STD = "moe-2022-chinese:S1.RW.01"


@pytest.fixture
def zh_child_std_setup(client, db, auth_headers):
    """zh-CN child with a beijing topic holding resolved standards + one legacy row."""
    child = _create_child(client, auth_headers, username="stdchild")
    child_headers = _child_login(client, child["username"])
    child_id = int(child["id"])

    resolved_topic = _create_topic(
        db,
        "std_resolved",
        source_taxonomy="beijing",
        name="Resolved Topic",
        curriculum_standards_json=json.dumps([_RESOLVED_STD], ensure_ascii=False),
    )
    legacy_topic = _create_topic(
        db,
        "std_legacy",
        source_taxonomy="beijing",
        name="Legacy Topic",
        curriculum_standards_json=json.dumps([_LEGACY_STD]),
    )

    db.add(
        LearningProgress(
            child_id=child_id, topic_id=legacy_topic.id, mastery_level="learning"
        )
    )
    db.flush()

    return {
        "child_headers": child_headers,
        "child_id": child_id,
        "resolved_topic": resolved_topic,
        "legacy_topic": legacy_topic,
    }


def test_global_topic_detail_returns_resolved_curriculum_standards(
    client, db, auth_headers, zh_child_std_setup
):
    """GET /learning/topics/{id} exposes the resolved title + code."""
    topic_id = zh_child_std_setup["resolved_topic"].id

    resp = client.get(f"/api/v1/learning/topics/{topic_id}", headers=auth_headers)

    assert resp.status_code in (200, 201)
    assert resp.json()["data"]["curriculum_standards"] == [_RESOLVED_STD]


def test_child_topic_detail_returns_resolved_curriculum_standards(
    client, zh_child_std_setup
):
    """The child endpoint the badge reads returns the same resolved entries."""
    topic_id = zh_child_std_setup["resolved_topic"].id

    resp = client.get(
        f"/api/v1/child/learning/topics/{topic_id}",
        headers=zh_child_std_setup["child_headers"],
    )

    assert resp.status_code in (200, 201)
    assert resp.json()["data"]["curriculum_standards"] == [_RESOLVED_STD]


def test_child_topic_detail_tolerates_legacy_standard_strings(
    client, zh_child_std_setup
):
    """A pre-U2 bare-string entry must not 500 — it degrades to code=None."""
    topic_id = zh_child_std_setup["legacy_topic"].id

    resp = client.get(
        f"/api/v1/child/learning/topics/{topic_id}",
        headers=zh_child_std_setup["child_headers"],
    )

    assert resp.status_code in (200, 201)
    assert resp.json()["data"]["curriculum_standards"] == [
        {"key": _LEGACY_STD, "name": _LEGACY_STD, "code": None}
    ]


def test_child_today_tolerates_legacy_standards_in_nested_topics(
    client, zh_child_std_setup
):
    """TodayLearningResponse.current_topic validates a legacy row."""
    resp = client.get(
        "/api/v1/child/learning/today",
        headers=zh_child_std_setup["child_headers"],
    )

    assert resp.status_code in (200, 201)
    current = resp.json()["data"]["current_topic"]
    assert current is not None
    assert int(current["id"]) == zh_child_std_setup["legacy_topic"].id
    assert current["curriculum_standards"] == [
        {"key": _LEGACY_STD, "name": _LEGACY_STD, "code": None}
    ]


def test_os_taxonomy_topic_returns_empty_curriculum_standards(
    client, db, auth_headers
):
    """os-taxonomy topics carry no resolved standards — an empty list, not null."""
    child = _create_child(
        client, auth_headers, username="ostdchild", language="en-US"
    )
    child_headers = _child_login(client, child["username"])

    os_topic = _create_topic(db, "std_os", source_taxonomy="os-taxonomy")

    resp = client.get(
        f"/api/v1/child/learning/topics/{os_topic.id}", headers=child_headers
    )

    assert resp.status_code in (200, 201)
    assert resp.json()["data"]["curriculum_standards"] == []


# ── source_taxonomy guard: create_session ─────────────────────────────────────


def test_create_session_rejects_cross_source_topic(client, db, auth_headers):
    """zh-CN child cannot start a session on an os-taxonomy topic."""
    child = _create_child(
        client, auth_headers, username="crosschild", language="zh-CN"
    )
    child_headers = _child_login(client, child["username"])

    # Seed beijing data so the fallback does not trigger — the child's
    # effective taxonomy is "beijing", not "os-taxonomy".
    _create_topic(db, "cross_bj_anchor", source_taxonomy="beijing")
    # Topic is os-taxonomy but child is zh-CN -> beijing
    os_topic = _create_topic(db, "cross_os", source_taxonomy="os-taxonomy")

    resp = client.post(
        "/api/v1/child/learning/sessions",
        headers=child_headers,
        json={"topic_id": str(os_topic.id), "session_type": "tutorial"},
    )
    assert resp.status_code == 404


def test_create_session_accepts_os_taxonomy_topic_under_fallback(
    client, db, auth_headers
):
    """Covers AE1 for the write path.  A zh-CN child with no beijing data
    resolves to os-taxonomy via fallback, so the cross-source guard must
    accept an os-taxonomy topic rather than rejecting it."""
    child = _create_child(
        client, auth_headers, username="fallbacksession", language="zh-CN"
    )
    child_headers = _child_login(client, child["username"])

    # No beijing rows anywhere — the helper falls back to os-taxonomy.
    os_topic = _create_topic(db, "fb_session_os", source_taxonomy="os-taxonomy")

    resp = client.post(
        "/api/v1/child/learning/sessions",
        headers=child_headers,
        json={"topic_id": str(os_topic.id), "session_type": "tutorial"},
    )
    assert resp.status_code in (200, 201)


def test_create_session_accepts_matching_source(client, db, auth_headers):
    """zh-CN child can start a session on a beijing topic."""
    child = _create_child(
        client, auth_headers, username="matchchild", language="zh-CN"
    )
    child_headers = _child_login(client, child["username"])

    bj_topic = _create_topic(db, "cross_bj", source_taxonomy="beijing")

    resp = client.post(
        "/api/v1/child/learning/sessions",
        headers=child_headers,
        json={"topic_id": str(bj_topic.id)},
    )
    assert resp.status_code in (200, 201)


# ── source_taxonomy guard: create_path ────────────────────────────────────────


def test_create_path_rejects_mixed_source_topics(client, db, auth_headers):
    """Parent cannot create a path mixing beijing and os-taxonomy topics."""
    bj_topic = _create_topic(db, "path_bj", source_taxonomy="beijing")
    os_topic = _create_topic(db, "path_os", source_taxonomy="os-taxonomy")

    # Create a child for the path
    child = _create_child(
        client, auth_headers, username="pathchild", language="zh-CN"
    )
    child_id = int(child["id"])

    resp = client.post(
        "/api/v1/family/learning/paths",
        headers=auth_headers,
        json={
            "child_id": str(child_id),
            "name": "Mixed Path",
            "topic_ids": [str(bj_topic.id), str(os_topic.id)],
        },
    )
    assert resp.status_code == 404


# ── Taxonomy fallback: zh-CN with no beijing data → os-taxonomy ──────────────


def test_zh_cn_fallback_to_os_taxonomy_when_no_beijing_data(
    client, db, auth_headers
):
    """Covers AE1. zh-CN child, no beijing data → clusters endpoint returns
    os-taxonomy data via the transparent fallback."""
    child = _create_child(
        client, auth_headers, username="fallbackchild", language="zh-CN"
    )
    child_headers = _child_login(client, child["username"])
    child_id = int(child["id"])

    # Only os-taxonomy topics/clusters exist — no beijing data at all
    os_topic = _create_topic(db, "fb_os", source_taxonomy="os-taxonomy", name="OS Fallback")
    db.add(LearningCluster(
        subject="mathematics", domain="FallbackDomain", age_group="mid",
        summary="Fallback cluster", source_taxonomy="os-taxonomy",
    ))
    db.add(LearningProgress(
        child_id=child_id, topic_id=os_topic.id, mastery_level="learning"
    ))
    db.flush()

    # Clusters endpoint returns os-taxonomy clusters (not empty)
    resp = client.get(
        "/api/v1/child/learning/clusters", headers=child_headers
    )
    assert resp.status_code == 200
    data = resp.json()["data"]
    assert len(data) > 0, "fallback should return os-taxonomy clusters, not empty"

    # Knowledge map shows os-taxonomy progress
    resp = client.get(
        "/api/v1/child/learning/map", headers=child_headers
    )
    assert resp.status_code == 200
    map_data = resp.json()["data"]
    topic_ids = {int(p["topic_id"]) for p in map_data}
    assert os_topic.id in topic_ids
