\set ON_ERROR_STOP on
CREATE DATABASE campus_library ENCODING 'UTF8';
\connect campus_library

BEGIN;
CREATE SCHEMA library;

CREATE TABLE library.book (
    id integer PRIMARY KEY,
    title varchar(120) NOT NULL,
    author varchar(80) NOT NULL
);
CREATE TABLE library.copy (
    id integer PRIMARY KEY,
    book_id integer NOT NULL REFERENCES library.book(id)
);
CREATE TABLE library.reader (
    id integer PRIMARY KEY,
    name varchar(40) NOT NULL
);
CREATE TABLE library.loan (
    id serial PRIMARY KEY,
    copy_id integer NOT NULL REFERENCES library.copy(id),
    reader_id integer NOT NULL REFERENCES library.reader(id),
    borrowed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    returned_at timestamptz,
    CONSTRAINT valid_return_time CHECK (returned_at IS NULL OR returned_at >= borrowed_at)
);
CREATE UNIQUE INDEX one_active_loan_per_copy ON library.loan(copy_id) WHERE returned_at IS NULL;

INSERT INTO library.book VALUES
    (1,'数据库系统概念','Abraham Silberschatz 等'),
    (2,'华为 openGauss 开源数据库实战','课程教材'),
    (3,'算法导论','Thomas H. Cormen 等'),
    (4,'计算机网络','Andrew S. Tanenbaum 等'),
    (5,'Java 核心技术','Cay S. Horstmann');
INSERT INTO library.copy VALUES (101,1),(102,1),(103,2),(104,3),(105,4),(106,5);
INSERT INTO library.reader VALUES (201,'示例读者甲'),(202,'示例读者乙'),(203,'示例读者丙');
INSERT INTO library.loan(copy_id,reader_id,borrowed_at,returned_at) VALUES
    (103,201,clock_timestamp()-interval '1 day',NULL),
    (105,202,clock_timestamp()-interval '3 days',clock_timestamp()-interval '2 days');

CREATE ROLE library_app LOGIN PASSWORD :'library_password';
GRANT CONNECT ON DATABASE campus_library TO library_app;
GRANT USAGE ON SCHEMA library TO library_app;
GRANT SELECT ON ALL TABLES IN SCHEMA library TO library_app;
GRANT INSERT (copy_id, reader_id), UPDATE (returned_at) ON library.loan TO library_app;
GRANT USAGE ON SEQUENCE library.loan_id_seq TO library_app;
COMMIT;
