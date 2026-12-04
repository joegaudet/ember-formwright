package com.joegaudet.formwright.idempotency.spring;

import java.lang.annotation.Documented;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * Marks a Spring MVC handler method, or each handler method of a controller, as required: a
 * request with no {@code Idempotency-Key} gets a 400 {@code missing-key} problem. A request with a
 * key gets the protection on each route, with or without this annotation.
 */
@Documented
@Retention(RetentionPolicy.RUNTIME)
@Target({ElementType.METHOD, ElementType.TYPE})
public @interface Idempotent {}
