using Microsoft.AspNetCore.Mvc;
using System;
using System.Collections.Generic;
using System.ComponentModel.DataAnnotations;

namespace inex.Services.Models.Records.Transaction;

public record TransactionFilterQuery : IValidatableObject
{
    [FromQuery(Name = "accountId")]
    public int[]? AccountIds { get; init; }

    [FromQuery(Name = "categoryId")]
    public int[]? CategoryIds { get; init; }

    [FromQuery(Name = "tag")]
    public string[]? Tags { get; init; }

    [FromQuery(Name = "ref")]
    public string[]? Refs { get; init; }

    [FromQuery(Name = "startDate")]
    public DateTime? StartDate { get; init; }

    [FromQuery(Name = "endDate")]
    public DateTime? EndDate { get; init; }

    [FromQuery(Name = "type")]
    public string? Type { get; init; }

    [FromQuery(Name = "search")]
    public string? Search { get; init; }

    [RegularExpression("^(income|expense|cashflow)$", ErrorMessage = "analytical_flow.invalid")]
    public string? AnalyticalFlow { get; init; }

    public bool IncludeCategories { get; init; }
    public bool MatchPreviousEndTime { get; init; }
    public DateTime? ReferenceStartDate { get; init; }
    public DateTime? ReferenceEndDate { get; init; }

    public IEnumerable<ValidationResult> Validate(ValidationContext validationContext)
    {
        if (ReferenceStartDate.HasValue != ReferenceEndDate.HasValue || ReferenceStartDate > ReferenceEndDate)
        {
            yield return new ValidationResult("reference_period.invalid", [nameof(ReferenceStartDate), nameof(ReferenceEndDate)]);
        }
    }
}
