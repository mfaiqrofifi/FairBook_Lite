package main

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"

	"github.com/joho/godotenv"
)

type Config struct {
	PostgresHost               string
	PostgresPort               string
	PostgresDB                 string
	PostgresUser               string
	PostgresPassword           string
	RedisHost                  string
	RedisPort                  string
	RedisPassword              string
	QueueName                  string
	SlotsCacheKey              string
	SlotLockTTLSeconds         int
	PaymentExpiryCheckSeconds  int
	WorkerMaxRetryCount        int
	WorkerRetryDelaySeconds    int
	SMTPHost                   string
	SMTPPort                   int
	SMTPUser                   string
	SMTPPassword               string
	SMTPFrom                   string
	BookingConfirmationToEmail string
}

func loadEnvFile() {
	_ = godotenv.Load()
	_ = godotenv.Load(filepath.Join("..", ".env"))
}

func loadConfig() Config {
	return Config{
		PostgresHost:               getenv("POSTGRES_HOST", "localhost"),
		PostgresPort:               getenv("POSTGRES_PORT", "5432"),
		PostgresDB:                 getenv("POSTGRES_DB", "fairbook_lite"),
		PostgresUser:               getenv("POSTGRES_USER", "postgres"),
		PostgresPassword:           getenv("POSTGRES_PASSWORD", "postgres"),
		RedisHost:                  getenv("REDIS_HOST", "localhost"),
		RedisPort:                  getenv("REDIS_PORT", "6379"),
		RedisPassword:              os.Getenv("REDIS_PASSWORD"),
		QueueName:                  getenv("BOOKINGS_QUEUE_NAME", "fairbook:bookings"),
		SlotsCacheKey:              getenv("SLOTS_LIST_CACHE_KEY", "fairbook:slots:list"),
		SlotLockTTLSeconds:         getenvInt("WORKER_SLOT_LOCK_TTL_SECONDS", 30),
		PaymentExpiryCheckSeconds:  getenvInt("WORKER_PAYMENT_EXPIRY_CHECK_SECONDS", 30),
		WorkerMaxRetryCount:        getenvInt("WORKER_MAX_RETRY_COUNT", 3),
		WorkerRetryDelaySeconds:    getenvInt("WORKER_RETRY_DELAY_SECONDS", 2),
		SMTPHost:                   os.Getenv("SMTP_HOST"),
		SMTPPort:                   getenvInt("SMTP_PORT", 587),
		SMTPUser:                   os.Getenv("SMTP_USER"),
		SMTPPassword:               os.Getenv("SMTP_PASSWORD"),
		SMTPFrom:                   os.Getenv("SMTP_FROM"),
		BookingConfirmationToEmail: os.Getenv("BOOKING_CONFIRMATION_TO_EMAIL"),
	}
}

func (c Config) PostgresURL() string {
	return fmt.Sprintf(
		"postgres://%s:%s@%s:%s/%s",
		c.PostgresUser,
		c.PostgresPassword,
		c.PostgresHost,
		c.PostgresPort,
		c.PostgresDB,
	)
}

func getenv(key string, fallback string) string {
	value := os.Getenv(key)
	if value == "" {
		return fallback
	}

	return value
}

func getenvInt(key string, fallback int) int {
	value := os.Getenv(key)
	if value == "" {
		return fallback
	}

	parsedValue, err := strconv.Atoi(value)
	if err != nil || parsedValue <= 0 {
		return fallback
	}

	return parsedValue
}
