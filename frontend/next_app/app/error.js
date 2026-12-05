"use client";

export default function Error({ error, reset }) {
  return (
    <div className="panel" style={{ maxWidth: 720, margin: "40px auto" }}>
      <div className="panel-header">
        <div>
          <p className="login-eyebrow">Something went wrong</p>
          <h1 className="panel-title" style={{ fontSize: 24 }}>The console hit an unexpected error</h1>
          <p className="panel-subtitle">You can try again without losing your session.</p>
        </div>
      </div>
      <div className="panel-body" style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        <div className="alert alert-error">
          <span className="alert-icon">!</span>
          <span>{error?.message || "Unexpected application error."}</span>
        </div>
        <div>
          <button className="btn btn-primary" onClick={reset}>Try again</button>
        </div>
      </div>
    </div>
  );
}
