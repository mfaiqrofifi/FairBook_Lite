package main

import (
	"context"
	"log"
)

func main() {
	ctx := context.Background()

	loadEnvFile()

	cfg := loadConfig()
	logger := log.Default()

	redisClient := newRedisClient(cfg)
	defer redisClient.Close()

	dbPool, err := newPostgresPool(ctx, cfg)
	if err != nil {
		logger.Fatalf("postgres connection failed: %v", err)
	}
	defer dbPool.Close()

	worker := NewWorker(cfg, dbPool, redisClient, logger)

	logger.Printf("worker started: queue=%s redis=%s:%s postgres_db=%s",
		cfg.QueueName,
		cfg.RedisHost,
		cfg.RedisPort,
		cfg.PostgresDB,
	)

	if err := worker.Run(ctx); err != nil {
		logger.Fatalf("worker stopped with error: %v", err)
	}
}
