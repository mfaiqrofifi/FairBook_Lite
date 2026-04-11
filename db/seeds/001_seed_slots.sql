INSERT INTO slots (name, quota, remaining_quota)
VALUES
    ('Morning Batch', 10, 10),
    ('Afternoon Batch', 15, 15),
    ('Evening Batch', 20, 20)
ON CONFLICT DO NOTHING;
