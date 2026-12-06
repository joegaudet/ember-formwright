<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

// The table of the database store of formwright/idempotency-laravel. Publish it with
// `php artisan vendor:publish --tag=idempotency-migrations`, then run `php artisan migrate`.

return new class extends Migration
{
    public function up(): void
    {
        $table = config('idempotency.table', 'idempotency_records');
        $connection = config('idempotency.connection');

        Schema::connection($connection)->create($table, function (Blueprint $table) {
            $table->char('store_key', 64)->primary();
            $table->char('fingerprint', 64);
            $table->string('state', 16);
            $table->string('token', 64);
            $table->integer('status')->nullable();
            $table->text('headers');
            $table->binary('body')->nullable();
            // Epoch ms: the lock expiry in flight, the record expiry when completed.
            $table->bigInteger('expires_at')->index();
        });

        // A MySQL BLOB holds 64 KiB only. A saved body can be 1 MiB (max_response_bytes).
        if (in_array(DB::connection($connection)->getDriverName(), ['mysql', 'mariadb'], true)) {
            DB::connection($connection)->statement("ALTER TABLE {$table} MODIFY body LONGBLOB NULL");
        }
    }

    public function down(): void
    {
        Schema::connection(config('idempotency.connection'))
            ->dropIfExists(config('idempotency.table', 'idempotency_records'));
    }
};
