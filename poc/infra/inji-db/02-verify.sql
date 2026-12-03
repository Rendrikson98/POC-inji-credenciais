-- Origem: teste-verificacao/inji-verify-files/init.sql, referencia inji-verify tag v1.0.0-rc.1.
-- Acrescentado em relacao ao original: cria o banco inji_verify e conecta nele antes do esquema verify.

CREATE DATABASE inji_verify;

\c inji_verify

CREATE SCHEMA IF NOT EXISTS verify;

CREATE TABLE IF NOT EXISTS verify.authorization_request_details (
    request_id character varying(40) NOT NULL,
    transaction_id character varying(40) NOT NULL,
    authorization_details text NOT NULL,
    expires_at bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS verify.vc_submission(
    transaction_id character varying(40) NOT NULL,
    vc text NOT NULL
);

-- Alinhado ao db_scripts/inji_verify/ddl/verify-vp_submission.sql da tag v1.0.0-rc.1 (o init.sql original
-- nao tinha response_code*, e o /v2/vp-submission e o /v2/vp-results davam 500).
CREATE TABLE IF NOT EXISTS verify.vp_submission(
    request_id character varying(40) NOT NULL,
    vp_token VARCHAR NULL,
    presentation_submission text NULL,
    error character varying(100) NULL,
    error_description character varying(200) NULL,
    response_code character varying(200) NULL,
    response_code_expiry_at TIMESTAMP WITH TIME ZONE NULL,
    response_code_used boolean DEFAULT false,
    CONSTRAINT pk_vp_submission_request_id PRIMARY KEY (request_id),
    CONSTRAINT uq_vp_submission_response_code UNIQUE (response_code)
);
