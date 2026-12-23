<?php

namespace App\Http\Requests\Article;

use App\Models\Article;
use App\Services\ImageResizer;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * Create and update of a blog article from the admin panel. Sent as
 * multipart (for the cover image), so the lists — faq, faq_en and
 * product_ids — arrive as JSON strings and are decoded here. An update
 * only touches the fields it sends.
 */
class SaveArticleRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $merge = [];

        foreach (['faq', 'faq_en', 'product_ids'] as $key) {
            if (is_string($this->input($key))) {
                $decoded = json_decode($this->input($key), true);
                $merge[$key] = is_array($decoded) ? $decoded : [];
            }
        }

        // Empty question/answer rows (an "add a question" left blank) are
        // dropped instead of failing validation.
        foreach (['faq', 'faq_en'] as $key) {
            $rows = $merge[$key] ?? $this->input($key);
            if (is_array($rows)) {
                $merge[$key] = array_values(array_filter(
                    $rows,
                    fn ($row) => is_array($row) && (filled($row['question'] ?? null) || filled($row['answer'] ?? null))
                ));
            }
        }

        if (! $this->route('article') && $this->title && ! $this->slug) {
            $merge['slug'] = Str::slug($this->title);
        }

        $this->merge($merge);
    }

    public function rules(): array
    {
        $creating = ! $this->route('article');
        $required = $creating ? 'required' : 'sometimes';

        return [
            'type' => [$required, Rule::in(Article::TYPES)],
            'title' => [$required, 'string', 'max:255'],
            'title_en' => ['nullable', 'string', 'max:255'],
            'slug' => [
                $required, 'string', 'max:255', 'regex:/^[a-z0-9]+(?:-[a-z0-9]+)*$/',
                Rule::unique('articles', 'slug')->ignore($this->route('article')),
            ],
            'excerpt' => ['nullable', 'string', 'max:1000'],
            'excerpt_en' => ['nullable', 'string', 'max:1000'],
            'content' => [$required, 'string', 'max:100000'],
            'content_en' => ['nullable', 'string', 'max:100000'],
            'meta_description' => ['nullable', 'string', 'max:320'],
            'meta_description_en' => ['nullable', 'string', 'max:320'],
            'faq' => ['sometimes', 'array', 'max:30'],
            'faq.*.question' => ['required', 'string', 'max:500'],
            'faq.*.answer' => ['required', 'string', 'max:5000'],
            'faq_en' => ['sometimes', 'array', 'max:30'],
            'faq_en.*.question' => ['required', 'string', 'max:500'],
            'faq_en.*.answer' => ['required', 'string', 'max:5000'],
            'product_ids' => ['sometimes', 'array', 'max:24'],
            'product_ids.*' => ['integer', 'distinct', 'exists:products,id'],
            'cover_image' => ['nullable', ImageResizer::uploadRule(), 'max:8192'],
            'remove_cover_image' => ['sometimes', 'boolean'],
            'is_published' => ['sometimes', 'boolean'],
            'published_at' => ['nullable', 'date'],
        ];
    }

    public function messages(): array
    {
        return [
            'slug.regex' => 'Le slug ne peut contenir que des lettres minuscules, des chiffres et des tirets.',
            'slug.unique' => 'Un autre article utilise déjà ce slug.',
            'faq.*.question.required' => 'Chaque réponse de la FAQ doit avoir sa question.',
            'faq.*.answer.required' => 'Chaque question de la FAQ doit avoir sa réponse.',
            'faq_en.*.question.required' => 'Chaque réponse de la FAQ anglaise doit avoir sa question.',
            'faq_en.*.answer.required' => 'Chaque question de la FAQ anglaise doit avoir sa réponse.',
        ];
    }
}
