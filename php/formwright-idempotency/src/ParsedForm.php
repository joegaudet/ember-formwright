<?php

declare(strict_types=1);

namespace Formwright\Idempotency;

use HashContext;

/**
 * A `multipart/form-data` body that PHP parsed before the middleware.
 *
 * PHP reads a multipart body into `$_POST` and `$_FILES` before the app runs, and then
 * `php://input` is empty. So the middleware cannot hash the raw parts (FR-3 of the protocol).
 * Instead, it makes each part again in the format of a browser, from the parsed fields and
 * files, and hashes it:
 *
 *     Content-Disposition: form-data; name="<name>"\r\n\r\n<value>
 *     Content-Disposition: form-data; name="<name>"; filename="<file name>"\r\n
 *     Content-Type: <type>\r\n\r\n<content>
 *
 * The fields come first, in the order of `$_POST`, then the files, in the order of `$_FILES`.
 * A nested name gets the brackets of PHP: `order[lines][0][sku]`. A file with an upload error
 * has an empty content and the header `X-Upload-Error: <code>`.
 *
 * For a form of a browser with its files after its fields, the result is the fingerprint of the
 * raw body. In each case, two sends of one form give one fingerprint, and the fingerprint covers
 * each value that the handler can read.
 */
final class ParsedForm
{
    private const CHUNK = 65_536;

    /**
     * @param  array<array-key, mixed>  $fields  The parsed fields, as in `$_POST`.
     * @param  list<ParsedFile>  $files  The parsed files, in order.
     * @param  int|null  $size  The size of the body, when the adapter knows it (Content-Length).
     */
    public function __construct(
        public readonly array $fields,
        public readonly array $files,
        private readonly ?int $size = null,
    ) {
    }

    /** The size of the body: the Content-Length, else the size of the values and the files. */
    public function size(): int
    {
        if ($this->size !== null) {
            return $this->size;
        }
        $size = 0;
        foreach (self::flatten($this->fields) as [, $value]) {
            $size += strlen($value);
        }
        foreach ($this->files as $file) {
            $size += $file->size();
        }

        return $size;
    }

    /**
     * The hex SHA-256 of each part, in order, for {@see Fingerprint::fromPartDigests()}.
     *
     * @return list<string>
     */
    public function digests(): array
    {
        $digests = [];
        foreach (self::flatten($this->fields) as [$name, $value]) {
            $digests[] = hash('sha256', 'Content-Disposition: form-data; name="'.$name."\"\r\n\r\n".$value);
        }
        foreach ($this->files as $file) {
            $digests[] = self::fileDigest($file);
        }

        return $digests;
    }

    private static function fileDigest(ParsedFile $file): string
    {
        $head = 'Content-Disposition: form-data; name="'.$file->name.'"; filename="'.$file->filename."\"\r\n";
        if ($file->contentType !== '') {
            $head .= 'Content-Type: '.$file->contentType."\r\n";
        }
        if ($file->error !== UPLOAD_ERR_OK) {
            $head .= 'X-Upload-Error: '.$file->error."\r\n";
        }
        $context = hash_init('sha256');
        hash_update($context, $head."\r\n");
        if ($file->error === UPLOAD_ERR_OK) {
            self::hashContent($context, $file);
        }

        return hash_final($context);
    }

    private static function hashContent(HashContext $context, ParsedFile $file): void
    {
        if ($file->path !== null) {
            hash_update_file($context, $file->path);

            return;
        }
        $stream = $file->stream;
        if ($stream === null) {
            return;
        }
        if ($stream->isSeekable()) {
            $stream->rewind();
        }
        while (! $stream->eof()) {
            hash_update($context, $stream->read(self::CHUNK));
        }
        if ($stream->isSeekable()) {
            $stream->rewind();
        }
    }

    /**
     * Each value of a nested field array, with its PHP name.
     *
     * @param  array<array-key, mixed>  $fields
     * @return list<array{0: string, 1: string}>
     */
    private static function flatten(array $fields, ?string $prefix = null): array
    {
        $out = [];
        foreach ($fields as $key => $value) {
            $name = $prefix === null ? (string) $key : "{$prefix}[{$key}]";
            if (is_array($value)) {
                array_push($out, ...self::flatten($value, $name));
            } else {
                $out[] = [$name, is_bool($value) ? ($value ? '1' : '') : (string) $value];
            }
        }

        return $out;
    }
}
