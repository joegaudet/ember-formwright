namespace Formwright.Idempotency.Conformance;

/// <summary>The option sets of a conformance app. The runner sets the name in <c>FW_IDEM_PROFILE</c>.</summary>
public static class Profiles
{
    /// <summary>The profile from the value of <c>FW_IDEM_PROFILE</c>.</summary>
    /// <param name="value">The value. Empty or null is <c>default</c>.</param>
    /// <returns><c>default</c> or <c>custom</c>.</returns>
    public static string From(string? value) => value switch
    {
        null or "" or "default" => "default",
        "custom" => "custom",
        _ => throw new ArgumentException($"FW_IDEM_PROFILE must be default or custom, not {value}"),
    };

    /// <summary>
    /// Sets the options of a profile. <c>default</c> keeps each default and requires a key on
    /// <c>/required</c> only. <c>custom</c> changes each option.
    /// </summary>
    /// <param name="options">The options of the middleware.</param>
    /// <param name="profile">The profile.</param>
    public static void Apply(IdempotencyOptions options, string profile)
    {
        if (profile == "default")
        {
            options.Required = new[] { "/required" };
            return;
        }
        options.Methods = ["POST", "PATCH", "PUT"];
        options.Required = true;
        options.Ttl = TimeSpan.FromMilliseconds(2_000);
        options.LockTimeout = TimeSpan.FromMilliseconds(2_000);
        options.SaveServerErrors = true;
        options.MaxBodyBytes = 2_048;
        options.MaxResponseBytes = 1_024;
        options.SaveHeaders = ["X-Saved"];
    }
}
