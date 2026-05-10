from fastapi import FastAPI, HTTPException, UploadFile, File
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional, List
import os

from database import get_db, init_db
from ai_service import analyze_work_instruction, generate_client_message

app = FastAPI(title="見積もりアシスタント")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

FRONTEND_DIR = os.path.join(os.path.dirname(__file__), "..", "frontend")


@app.on_event("startup")
def startup():
    init_db()


# ── Models ──────────────────────────────────────────────────────────────────

class ClientCreate(BaseModel):
    name: str
    notes: str = ""


class ClientPricingUpsert(BaseModel):
    item_name: str
    unit_price: int


class EstimateItemModel(BaseModel):
    item_name: str
    description: str = ""
    quantity: float = 1
    unit: str = "式"
    unit_price: int = 0
    total_price: int = 0
    sort_order: int = 0


class EstimateCreate(BaseModel):
    client_id: Optional[int] = None
    title: str
    input_text: str = ""
    items: List[EstimateItemModel] = []
    client_message: str = ""


class EstimateUpdate(BaseModel):
    title: Optional[str] = None
    status: Optional[str] = None
    items: Optional[List[EstimateItemModel]] = None
    client_message: Optional[str] = None


class AnalyzeRequest(BaseModel):
    text: str
    client_id: Optional[int] = None


class GenerateMessageRequest(BaseModel):
    client_name: str
    items: List[EstimateItemModel]
    total: int
    notes: str = ""


class FeedbackCreate(BaseModel):
    estimate_id: int
    original_total: int
    final_total: int
    notes: str = ""


# ── Clients ──────────────────────────────────────────────────────────────────

@app.get("/api/clients")
def list_clients():
    db = get_db()
    rows = db.execute("SELECT * FROM clients ORDER BY name").fetchall()
    db.close()
    return [dict(r) for r in rows]


@app.post("/api/clients", status_code=201)
def create_client(body: ClientCreate):
    db = get_db()
    cur = db.execute(
        "INSERT INTO clients (name, notes) VALUES (?, ?)",
        (body.name, body.notes),
    )
    db.commit()
    row = db.execute("SELECT * FROM clients WHERE id=?", (cur.lastrowid,)).fetchone()
    db.close()
    return dict(row)


@app.get("/api/clients/{client_id}")
def get_client(client_id: int):
    db = get_db()
    row = db.execute("SELECT * FROM clients WHERE id=?", (client_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Client not found")
    pricing = db.execute(
        "SELECT * FROM client_pricing WHERE client_id=? ORDER BY item_name",
        (client_id,),
    ).fetchall()
    db.close()
    return {**dict(row), "pricing": [dict(p) for p in pricing]}


@app.put("/api/clients/{client_id}")
def update_client(client_id: int, body: ClientCreate):
    db = get_db()
    db.execute(
        "UPDATE clients SET name=?, notes=? WHERE id=?",
        (body.name, body.notes, client_id),
    )
    db.commit()
    row = db.execute("SELECT * FROM clients WHERE id=?", (client_id,)).fetchone()
    db.close()
    return dict(row)


@app.delete("/api/clients/{client_id}", status_code=204)
def delete_client(client_id: int):
    db = get_db()
    db.execute("DELETE FROM clients WHERE id=?", (client_id,))
    db.commit()
    db.close()


@app.put("/api/clients/{client_id}/pricing")
def upsert_client_pricing(client_id: int, body: ClientPricingUpsert):
    db = get_db()
    db.execute(
        """INSERT INTO client_pricing (client_id, item_name, unit_price)
           VALUES (?, ?, ?)
           ON CONFLICT(client_id, item_name) DO UPDATE SET unit_price=excluded.unit_price""",
        (client_id, body.item_name, body.unit_price),
    )
    db.execute(
        "INSERT INTO pricing_history (client_id, item_name, price, source) VALUES (?,?,?,'manual')",
        (client_id, body.item_name, body.unit_price),
    )
    db.commit()
    db.close()
    return {"ok": True}


@app.delete("/api/clients/{client_id}/pricing/{item_name}", status_code=204)
def delete_client_pricing(client_id: int, item_name: str):
    db = get_db()
    db.execute(
        "DELETE FROM client_pricing WHERE client_id=? AND item_name=?",
        (client_id, item_name),
    )
    db.commit()
    db.close()


# ── AI ───────────────────────────────────────────────────────────────────────

@app.post("/api/analyze")
def analyze(body: AnalyzeRequest):
    db = get_db()
    client_pricing = []
    if body.client_id:
        rows = db.execute(
            "SELECT item_name, unit_price FROM client_pricing WHERE client_id=?",
            (body.client_id,),
        ).fetchall()
        client_pricing = [dict(r) for r in rows]

    past = db.execute(
        """SELECT ei.item_name, ei.unit_price
           FROM estimate_items ei
           JOIN estimates e ON e.id = ei.estimate_id
           WHERE (:cid IS NULL OR e.client_id = :cid)
           ORDER BY e.created_at DESC LIMIT 50""",
        {"cid": body.client_id},
    ).fetchall()
    db.close()

    result = analyze_work_instruction(
        body.text,
        client_pricing=client_pricing if client_pricing else None,
        past_estimates=[dict(r) for r in past] if past else None,
    )
    return result


@app.post("/api/generate-message")
def gen_message(body: GenerateMessageRequest):
    text = generate_client_message(
        body.client_name,
        [i.model_dump() for i in body.items],
        body.total,
        body.notes,
    )
    return {"message": text}


@app.post("/api/upload-text")
async def upload_text(file: UploadFile = File(...)):
    content = await file.read()
    try:
        text = content.decode("utf-8")
    except UnicodeDecodeError:
        text = content.decode("shift_jis", errors="replace")
    return {"text": text}


# ── Estimates ────────────────────────────────────────────────────────────────

@app.get("/api/estimates")
def list_estimates(client_id: Optional[int] = None):
    db = get_db()
    if client_id:
        rows = db.execute(
            "SELECT e.*, c.name as client_name FROM estimates e LEFT JOIN clients c ON c.id=e.client_id WHERE e.client_id=? ORDER BY e.created_at DESC",
            (client_id,),
        ).fetchall()
    else:
        rows = db.execute(
            "SELECT e.*, c.name as client_name FROM estimates e LEFT JOIN clients c ON c.id=e.client_id ORDER BY e.created_at DESC"
        ).fetchall()
    db.close()
    return [dict(r) for r in rows]


@app.post("/api/estimates", status_code=201)
def create_estimate(body: EstimateCreate):
    total = sum(i.total_price for i in body.items)
    db = get_db()
    cur = db.execute(
        "INSERT INTO estimates (client_id, title, input_text, total, client_message) VALUES (?,?,?,?,?)",
        (body.client_id, body.title, body.input_text, total, body.client_message),
    )
    est_id = cur.lastrowid
    for i, item in enumerate(body.items):
        db.execute(
            "INSERT INTO estimate_items (estimate_id, item_name, description, quantity, unit, unit_price, total_price, sort_order) VALUES (?,?,?,?,?,?,?,?)",
            (est_id, item.item_name, item.description, item.quantity, item.unit, item.unit_price, item.total_price, i),
        )
    db.commit()
    row = db.execute("SELECT * FROM estimates WHERE id=?", (est_id,)).fetchone()
    items = db.execute("SELECT * FROM estimate_items WHERE estimate_id=? ORDER BY sort_order", (est_id,)).fetchall()
    db.close()
    return {**dict(row), "items": [dict(i) for i in items]}


@app.get("/api/estimates/{est_id}")
def get_estimate(est_id: int):
    db = get_db()
    row = db.execute(
        "SELECT e.*, c.name as client_name FROM estimates e LEFT JOIN clients c ON c.id=e.client_id WHERE e.id=?",
        (est_id,),
    ).fetchone()
    if not row:
        raise HTTPException(404, "Not found")
    items = db.execute(
        "SELECT * FROM estimate_items WHERE estimate_id=? ORDER BY sort_order", (est_id,)
    ).fetchall()
    feedback = db.execute(
        "SELECT * FROM estimate_feedback WHERE estimate_id=? ORDER BY created_at DESC", (est_id,)
    ).fetchall()
    db.close()
    return {**dict(row), "items": [dict(i) for i in items], "feedback": [dict(f) for f in feedback]}


@app.put("/api/estimates/{est_id}")
def update_estimate(est_id: int, body: EstimateUpdate):
    db = get_db()
    if not db.execute("SELECT id FROM estimates WHERE id=?", (est_id,)).fetchone():
        raise HTTPException(404, "Not found")

    if body.title is not None:
        db.execute("UPDATE estimates SET title=?, updated_at=datetime('now','localtime') WHERE id=?", (body.title, est_id))
    if body.status is not None:
        db.execute("UPDATE estimates SET status=?, updated_at=datetime('now','localtime') WHERE id=?", (body.status, est_id))
    if body.client_message is not None:
        db.execute("UPDATE estimates SET client_message=?, updated_at=datetime('now','localtime') WHERE id=?", (body.client_message, est_id))

    if body.items is not None:
        db.execute("DELETE FROM estimate_items WHERE estimate_id=?", (est_id,))
        total = 0
        for i, item in enumerate(body.items):
            db.execute(
                "INSERT INTO estimate_items (estimate_id, item_name, description, quantity, unit, unit_price, total_price, sort_order) VALUES (?,?,?,?,?,?,?,?)",
                (est_id, item.item_name, item.description, item.quantity, item.unit, item.unit_price, item.total_price, i),
            )
            total += item.total_price
        db.execute("UPDATE estimates SET total=?, updated_at=datetime('now','localtime') WHERE id=?", (total, est_id))

        # 学習: クライアントの単価を自動更新
        est = db.execute("SELECT client_id FROM estimates WHERE id=?", (est_id,)).fetchone()
        if est and est["client_id"]:
            cid = est["client_id"]
            for item in body.items:
                if item.unit_price > 0:
                    db.execute(
                        """INSERT INTO client_pricing (client_id, item_name, unit_price)
                           VALUES (?, ?, ?)
                           ON CONFLICT(client_id, item_name) DO UPDATE SET unit_price=excluded.unit_price""",
                        (cid, item.item_name, item.unit_price),
                    )
                    db.execute(
                        "INSERT INTO pricing_history (client_id, item_name, price, source) VALUES (?,?,?,'estimate')",
                        (cid, item.item_name, item.unit_price),
                    )

    db.commit()
    db.close()
    return get_estimate(est_id)


@app.delete("/api/estimates/{est_id}", status_code=204)
def delete_estimate(est_id: int):
    db = get_db()
    db.execute("DELETE FROM estimates WHERE id=?", (est_id,))
    db.commit()
    db.close()


@app.post("/api/feedback", status_code=201)
def add_feedback(body: FeedbackCreate):
    db = get_db()
    db.execute(
        "INSERT INTO estimate_feedback (estimate_id, original_total, final_total, notes) VALUES (?,?,?,?)",
        (body.estimate_id, body.original_total, body.final_total, body.notes),
    )
    db.execute(
        "UPDATE estimates SET status='sent', updated_at=datetime('now','localtime') WHERE id=?",
        (body.estimate_id,),
    )
    db.commit()
    db.close()
    return {"ok": True}


# ── Static files ─────────────────────────────────────────────────────────────

app.mount("/", StaticFiles(directory=FRONTEND_DIR, html=True), name="static")
