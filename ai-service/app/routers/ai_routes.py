import uuid

from fastapi import APIRouter, Depends, HTTPException

from ..ai import service as svc
from ..ai.service import EVALUATIONS_JSON, RUBRIC_JSON
from ..db import Ctx, ctx_user, need
from ..models import AnalyzeIn, ApplyIn, DraftIn, RubricIn, ScoreIn
from .sponsors import my_sponsor_id

router = APIRouter(tags=["ai"])


@router.post("/analyze")
async def analyze(body: AnalyzeIn, c: Ctx = Depends(ctx_user)):
    """validate -> extract -> check missing. Send a registered PDF (file_id) or text (for PowerPoint and Word the browser already extracts).
    Nothing is written to a request: the organizer reviews the result, then calls /analyses/{id}/apply or edits the form."""
    return await svc.analyze_document(c, body)


@router.get("/analyses/{analysis_id}")
async def get_analysis(analysis_id: uuid.UUID, c: Ctx = Depends(ctx_user)):
    return await svc.get_analysis(c, analysis_id)


@router.post("/analyses/{analysis_id}/apply")
async def apply_analysis(analysis_id: uuid.UUID, body: ApplyIn, c: Ctx = Depends(ctx_user)):
    return await svc.apply_analysis(c, analysis_id, body.request_id)


@router.post("/rubrics/draft", status_code=201)
async def draft(body: DraftIn, c: Ctx = Depends(ctx_user)):
    """Plain-words goals in, a draft rubric out (3 to 6 criteria with weights and rating guides). Nothing scores until the sponsor approves it."""
    return await svc.draft_rubric(c, body.goals_text)


@router.post("/rubrics", status_code=201)
async def create_rubric(body: RubricIn, c: Ctx = Depends(ctx_user)):
    """The same without the model: the sponsor writes the criteria."""
    async with c.tx() as db:
        await my_sponsor_id(db)
        rid = await svc.save_rubric(db, None, body.goals_text, _criteria(body))
        return await db.fetchval(RUBRIC_JSON, rid)


@router.get("/rubrics")
async def list_rubrics(c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        await my_sponsor_id(db)
        return await db.fetchval("select coalesce(jsonb_agg(jsonb_build_object('id', id, 'version', version, 'status', status, 'approved_at', approved_at) order by version desc), '[]'::jsonb) from rs.rubrics")


@router.get("/rubrics/{rubric_id}")
async def get_rubric(rubric_id: uuid.UUID, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        return need(await db.fetchval(RUBRIC_JSON, rubric_id))


@router.put("/rubrics/{rubric_id}")
async def edit_rubric(rubric_id: uuid.UUID, body: RubricIn, c: Ctx = Depends(ctx_user)):
    """Replace a draft's criteria. An approved rubric is frozen: change it by drafting a new version."""
    async with c.tx() as db:
        await my_sponsor_id(db)
        st = need(await db.fetchval("select status from rs.rubrics where id = $1", rubric_id), "rubric_not_found")
        if st != "draft":
            raise HTTPException(409, "approved_rubrics_are_frozen")
        await svc.save_rubric(db, rubric_id, body.goals_text, _criteria(body))
        return await db.fetchval(RUBRIC_JSON, rubric_id)


@router.post("/rubrics/{rubric_id}/approve")
async def approve(rubric_id: uuid.UUID, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        version = await db.fetchval("select rs.approve_rubric($1)", rubric_id)
        return {"approved_version": version}


@router.delete("/rubrics/{rubric_id}", status_code=204)
async def delete_rubric(rubric_id: uuid.UUID, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        await my_sponsor_id(db)
        if await db.execute("delete from rs.rubrics where id = $1 and status = 'draft'", rubric_id) == "DELETE 0":
            raise HTTPException(404, "draft_not_found")


def _criteria(body: RubricIn) -> list[dict]:
    from ..util import slugify, unique_key
    taken: set[str] = {c.key for c in body.criteria if c.key}
    out = []
    for cr in body.criteria:
        key = cr.key or unique_key(slugify(cr.name), taken)
        taken.add(key)
        out.append({"key": key, "name": cr.name, "description": cr.description, "weight": cr.weight, "levels": cr.levels})
    return out


@router.post("/requests/{request_id}/score")
async def score(request_id: uuid.UUID, body: ScoreIn, c: Ctx = Depends(ctx_user)):
    """Hard rules first, in code. Only an eligible request is rated by the model; the total is computed in code and the sponsor decides."""
    return await svc.score_request(c, request_id, body.rubric_id)


@router.get("/requests/{request_id}/evaluations")
async def evaluations(request_id: uuid.UUID, c: Ctx = Depends(ctx_user)):
    async with c.tx() as db:
        await my_sponsor_id(db)
        return await db.fetchval(EVALUATIONS_JSON, request_id)
